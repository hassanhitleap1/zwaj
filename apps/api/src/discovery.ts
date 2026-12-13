import { Body, Controller, Get, Post, Query, UseGuards, ForbiddenException, BadRequestException, NotFoundException, ConflictException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuthGuard, UserId, parse, uuid, boundedLimit } from './common';
import { Database } from './database';
import { canonicalPair,pairLock } from './logic';
import { entitlementQuery } from './subscriptions';
import { spendCoins } from './coins';
import { randomUUID } from 'node:crypto';
import { notify } from './notify';

@Controller('discovery')
@UseGuards(AuthGuard)
export class DiscoveryController {
  constructor(private readonly database:Database){}
  @Get('recommendations') async recommend(@UserId() userId:string,@Query('limit') raw:unknown){
    await this.database.active(userId);
    const limit=parse(boundedLimit,raw);
    return this.database.db.execute(recommendationsQuery(userId,limit??30));
  }
  @Get('likes') async received(@UserId() userId:string){
    await this.database.active(userId);
    const [ent]=await this.database.db.execute(entitlementQuery(userId));
    // Plans with reveal, or a one-day reveal bought with coins, can see who liked them.
    const [reveal]=await this.database.db.execute(sql`select max(ends_at) as ends_at from like_reveals where user_id=${userId} and ends_at>now(3)`);
    const revealed=Boolean(ent.reveal_likes)||Boolean(reveal?.ends_at);
    const visibleLikes=sql`from likes l join profiles p on p.id=l.sender_id
      where l.receiver_id=${userId} and p.visible and p.suspended_at is null
        and not exists(select 1 from blocks b where (b.blocker_id=l.sender_id and b.blocked_id=l.receiver_id) or (b.blocker_id=l.receiver_id and b.blocked_id=l.sender_id))`;
    if(!revealed){
      // Locked plans only see counts: never load identities that will not be shown.
      const [count]=await this.database.db.execute(sql`select count(*) as count,coalesce(sum(l.priority),0) as priority_count ${visibleLikes}`);
      return {count:count.count,priorityCount:count.priority_count,locked:true,revealEndsAt:null,people:[]};
    }
    // One query: window counts are computed over all matching likes before LIMIT applies.
    const rows=await this.database.db.execute(sql`
      select p.id,p.display_name,p.country,p.city,timestampdiff(year,p.birth_date,curdate()) as age,(p.verified_at is not null) verified,l.created_at,
        l.priority,l.note,count(*) over() as total,sum(l.priority) over() as priority_total ${visibleLikes}
      order by l.priority desc,l.created_at desc limit 100`);
    const total=rows.length?Number(rows[0].total):0;
    const priorityCount=rows.length?Number(rows[0].priority_total):0;
    return {count:total,priorityCount,locked:false,revealEndsAt:ent.reveal_likes?null:reveal.ends_at,
      people:rows.map(({total:_t,priority_total:_p,...person}:any)=>person)};
  }
  @Post('likes') async like(@UserId() userId:string,@Body() raw:unknown){
    // useCoins: when today's free likes are used up, pay the extra_like cost instead of failing.
    const p=parse(z.object({targetId:uuid,useCoins:z.boolean().optional(),requestId:uuid.optional()}).strict()
      .refine(v=>!v.useCoins||!!v.requestId,'requestId is required when using coins'),raw);
    return this.database.db.transaction(tx=>performLike(tx,userId,p.targetId,p.useCoins?{mode:'extra',requestId:p.requestId!}:{mode:'normal'}));
  }
  @Post('boost') async boost(@UserId() userId:string){
    await this.database.active(userId);
    return this.database.db.transaction(async tx=>{
      await tx.lock('boost:'+userId);
      const [ent]=await tx.execute(entitlementQuery(userId));
      const [used]=await tx.execute(sql`select count(*) as count,coalesce(max(ends_at>now(3)),0) as active from boosts where user_id=${userId} and created_at>=date_format(now(3),'%Y-%m-01')`);
      if(used.active) throw new ConflictException('Boost already active');
      if(Number(used.count)>=Number(ent.monthly_boosts)) throw new ForbiddenException('No boosts available');
      const id=randomUUID();
      await tx.execute(sql`insert into boosts(id,user_id,ends_at) values(${id},${userId},now(3)+interval 30 minute)`);
      const [boost]=await tx.execute(sql`select * from boosts where id=${id}`);
      return boost;
    });
  }
}

type LikeOptions={mode:'normal'}|{mode:'extra',requestId:string}|{mode:'priority',requestId:string,note?:string};
/** Shared like flow for free, coin-paid extra and priority likes. Must run inside a transaction. */
export async function performLike(tx:any,userId:string,targetId:string,opts:LikeOptions){
  if(targetId===userId) throw new BadRequestException('Cannot like yourself');
  const [a,b]=canonicalPair(userId,targetId);
  await tx.lock('quota:'+userId);
  await tx.lock(pairLock(userId,targetId));
  const [eligible]=await tx.execute(sql`
   select p.id from profiles p join profiles me on me.id=${userId}
   where p.id=${targetId} and p.gender<>me.gender and p.visible and me.visible and p.suspended_at is null and me.suspended_at is null
   and not exists(select 1 from blocks x where (x.blocker_id=p.id and x.blocked_id=me.id) or (x.blocker_id=me.id and x.blocked_id=p.id))`);
  if(!eligible) throw new NotFoundException('Profile unavailable');
  const [existing]=await tx.execute(sql`select priority from likes where sender_id=${userId} and receiver_id=${targetId}`);
  let coinsSpent=0;
  if(opts.mode==='priority'){
    if(existing?.priority) throw new ConflictException('Priority interest already sent');
    coinsSpent=await spendCoins(tx,userId,'priority_like',opts.requestId);
    const note=opts.note??null;
    if(existing) await tx.execute(sql`update likes set priority=true,note=${note} where sender_id=${userId} and receiver_id=${targetId}`);
    else await tx.execute(sql`insert into likes(sender_id,receiver_id,priority,note) values(${userId},${targetId},true,${note})`);
    await notify(tx,targetId,'like');
  } else if(!existing){
    const [ent]=await tx.execute(entitlementQuery(userId));
    // Priority likes are paid separately and do not use up the free daily allowance.
    const [usage]=await tx.execute(sql`select count(*) as count from likes where sender_id=${userId} and not priority and created_at>=curdate()`);
    if(Number(usage.count)>=Number(ent.daily_likes)){
      if(opts.mode!=='extra') throw new ForbiddenException('Daily interest limit reached');
      coinsSpent=await spendCoins(tx,userId,'extra_like',opts.requestId);
    }
    await tx.execute(sql`insert into likes(sender_id,receiver_id) values(${userId},${targetId})`);
    await notify(tx,targetId,'like');
  }
  const [mutual]=await tx.execute(sql`select 1 from likes where sender_id=${targetId} and receiver_id=${userId}`);
  if(!mutual) return {matched:false,conversationId:null,coinsSpent};
  // The pair lock above makes check-then-insert safe.
  const [conversation]=await tx.execute(sql`select id from conversations where member_a=${a} and member_b=${b}`);
  if(conversation) return {matched:true,conversationId:conversation.id,coinsSpent};
  const id=randomUUID();
  await tx.execute(sql`insert into conversations(id,member_a,member_b) values(${id},${a},${b})`);
  await notify(tx,a,'match',id);
  await notify(tx,b,'match',id);
  return {matched:true,conversationId:id,coinsSpent};
}

/** Positions 0..14 of a JSON array (profiles hold at most 15 interests). */
const positions=sql.raw(Array.from({length:15},(_,i)=>`select ${i} as n`).join(' union all '));
/** Mutual mandatory age/country filters, then transparent preference signals. Shared by discovery and daily picks. */
export const recommendationsQuery=(userId:string,limit:number)=>sql`
      select p.id,p.display_name,p.gender,p.country,p.city,p.bio,p.goals,p.marital_status,p.interests,
        (p.verified_at is not null) as verified,timestampdiff(year,p.birth_date,curdate()) as age,
        (60 + case when p.country=me.country then 15 else 0 end
         + case when p.country=me.country and lower(p.city)=lower(me.city) then 10 else 0 end
         + least(15,5*(select count(distinct lower(json_value(p.interests,concat('$[',x.n,']')))) from (${positions}) x
             where x.n<json_length(p.interests) and json_contains(lower(me.interests),json_quote(lower(json_value(p.interests,concat('$[',x.n,']')))))))) as recommendation_score
      from profiles p
      join profiles me on me.id=${userId}
      left join preferences mine on mine.user_id=me.id
      left join preferences theirs on theirs.user_id=p.id
      where p.id<>me.id and p.visible and p.suspended_at is null
        -- Equality and birth-date ranges (not "<>" or age functions) let profiles_discovery_idx narrow the scan.
        and p.gender=(case me.gender when 'male' then 'female' else 'male' end)
        and p.birth_date<=curdate()-interval coalesce(mine.min_age,18) year
        and p.birth_date>curdate()-interval (coalesce(mine.max_age,65)+1) year
        and timestampdiff(year,me.birth_date,curdate()) between coalesce(theirs.min_age,18) and coalesce(theirs.max_age,65)
        and (coalesce(json_length(mine.countries),0)=0 or json_contains(mine.countries,json_quote(p.country)))
        and (coalesce(json_length(theirs.countries),0)=0 or json_contains(theirs.countries,json_quote(me.country)))
        and not exists(select 1 from blocks b where (b.blocker_id=me.id and b.blocked_id=p.id) or (b.blocker_id=p.id and b.blocked_id=me.id))
        and not exists(select 1 from likes l where l.sender_id=me.id and l.receiver_id=p.id)
      order by exists(select 1 from boosts b where b.user_id=p.id and b.ends_at>now(3)) desc,
        recommendation_score desc, (p.verified_at is not null) desc, p.updated_at desc,p.id
      limit ${limit}`;

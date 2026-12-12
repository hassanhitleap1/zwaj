import { Body, Controller, Get, Post, Query, UseGuards, ForbiddenException, BadRequestException, NotFoundException, ConflictException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuthGuard, UserId, parse, uuid, boundedLimit } from './common';
import { Database } from './database';
import { canonicalPair,pairLock } from './logic';
import { entitlementQuery } from './subscriptions';

@Controller('discovery')
@UseGuards(AuthGuard)
export class DiscoveryController {
  constructor(private readonly database:Database){}
  @Get('recommendations') async recommend(@UserId() userId:string,@Query('limit') raw:unknown){
    await this.database.active(userId);
    const limit=parse(boundedLimit,raw);
    // Mutual mandatory age/country filters, then transparent preference signals.
    return this.database.db.execute(sql`
      select p.id,p.display_name,p.gender,p.country,p.city,p.bio,p.goals,p.marital_status,p.interests,
        (p.verified_at is not null) as verified,extract(year from age(p.birth_date))::int as age,
        (60 + case when p.country=me.country then 15 else 0 end
         + case when p.country=me.country and lower(p.city)=lower(me.city) then 10 else 0 end
         + least(15,5*(select count(distinct x)::int from unnest(p.interests) x where lower(x) in (select lower(y) from unnest(me.interests) y))))::int as recommendation_score
      from public.profiles p
      join public.profiles me on me.id=${userId}::uuid
      left join public.preferences mine on mine.user_id=me.id
      left join public.preferences theirs on theirs.user_id=p.id
      where p.id<>me.id and p.visible and p.suspended_at is null
        -- Equality and birth-date ranges (not "<>" or age()) let profiles_discovery_idx narrow the scan.
        and p.gender=(case me.gender when 'male' then 'female' else 'male' end)
        and p.birth_date<=(current_date-make_interval(years=>coalesce(mine.min_age,18)))::date
        and p.birth_date>(current_date-make_interval(years=>coalesce(mine.max_age,65)+1))::date
        and extract(year from age(me.birth_date)) between coalesce(theirs.min_age,18) and coalesce(theirs.max_age,65)
        and (coalesce(cardinality(mine.countries),0)=0 or p.country=any(mine.countries))
        and (coalesce(cardinality(theirs.countries),0)=0 or me.country=any(theirs.countries))
        and not exists(select 1 from public.blocks b where (b.blocker_id=me.id and b.blocked_id=p.id) or (b.blocker_id=p.id and b.blocked_id=me.id))
        and not exists(select 1 from public.likes l where l.sender_id=me.id and l.receiver_id=p.id)
      order by exists(select 1 from public.boosts b where b.user_id=p.id and b.ends_at>now()) desc,
        recommendation_score desc, (p.verified_at is not null) desc, p.updated_at desc,p.id
      limit ${limit}`);
  }
  @Get('likes') async received(@UserId() userId:string){
    await this.database.active(userId);
    const [ent]=await this.database.db.execute(entitlementQuery(userId));
    const visibleLikes=sql`from public.likes l join public.profiles p on p.id=l.sender_id
      where l.receiver_id=${userId}::uuid and p.visible and p.suspended_at is null
        and not exists(select 1 from public.blocks b where (b.blocker_id=l.sender_id and b.blocked_id=l.receiver_id) or (b.blocker_id=l.receiver_id and b.blocked_id=l.sender_id))`;
    if(!ent.reveal_likes){
      // Locked plans only see the count: never load identities that will not be shown.
      const [count]=await this.database.db.execute(sql`select count(*)::int as count ${visibleLikes}`);
      return {count:count.count,locked:true,people:[]};
    }
    // One query: the window count is computed over all matching likes before LIMIT applies.
    const rows=await this.database.db.execute(sql`
      select p.id,p.display_name,p.country,p.city,extract(year from age(p.birth_date))::int as age,(p.verified_at is not null) verified,l.created_at,
        count(*) over()::int as total ${visibleLikes}
      order by l.created_at desc limit 100`);
    const total=rows.length?Number(rows[0].total):0;
    return {count:total,locked:false,people:rows.map(({total:_,...person}:any)=>person)};
  }
  @Post('likes') async like(@UserId() userId:string,@Body() raw:unknown){
    const {targetId}=parse(z.object({targetId:uuid}).strict(),raw);
    if(targetId===userId) throw new BadRequestException('Cannot like yourself');
    const [a,b]=canonicalPair(userId,targetId);
    return this.database.db.transaction(async tx=>{
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${'quota:'+userId},0))`);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${pairLock(userId,targetId)},0))`);
      const [eligible]=await tx.execute(sql`
       select p.id from public.profiles p join public.profiles me on me.id=${userId}::uuid
       where p.id=${targetId}::uuid and p.gender<>me.gender and p.visible and me.visible and p.suspended_at is null and me.suspended_at is null
       and not exists(select 1 from public.blocks x where (x.blocker_id=p.id and x.blocked_id=me.id) or (x.blocker_id=me.id and x.blocked_id=p.id))`);
      if(!eligible) throw new NotFoundException('Profile unavailable');
      const [existing]=await tx.execute(sql`select 1 from public.likes where sender_id=${userId}::uuid and receiver_id=${targetId}::uuid`);
      if(!existing){
        const [ent]=await tx.execute(entitlementQuery(userId));
        const [usage]=await tx.execute(sql`select count(*)::int as count from public.likes where sender_id=${userId}::uuid and created_at>=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC'`);
        if(Number(usage.count)>=Number(ent.daily_likes)) throw new ForbiddenException('Daily interest limit reached');
        await tx.execute(sql`insert into public.likes(sender_id,receiver_id) values(${userId}::uuid,${targetId}::uuid)`);
        await tx.execute(sql`insert into public.notifications(user_id,kind) values(${targetId}::uuid,'like')`);
      }
      const [mutual]=await tx.execute(sql`select 1 from public.likes where sender_id=${targetId}::uuid and receiver_id=${userId}::uuid`);
      if(!mutual) return {matched:false,conversationId:null};
      const [created]=await tx.execute(sql`insert into public.conversations(member_a,member_b) values(${a}::uuid,${b}::uuid) on conflict do nothing returning id`);
      if(created){
        await tx.execute(sql`insert into public.notifications(user_id,kind,target_id) values(${a}::uuid,'match',${created.id}::uuid),(${b}::uuid,'match',${created.id}::uuid)`);
        return {matched:true,conversationId:created.id};
      }
      const [conversation]=await tx.execute(sql`select id from public.conversations where member_a=${a}::uuid and member_b=${b}::uuid`);
      return {matched:true,conversationId:conversation.id};
    });
  }
  @Post('boost') async boost(@UserId() userId:string){
    await this.database.active(userId);
    return this.database.db.transaction(async tx=>{
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${'boost:'+userId},0))`);
      const [ent]=await tx.execute(entitlementQuery(userId));
      const [used]=await tx.execute(sql`select count(*)::int as count,coalesce(bool_or(ends_at>now()),false) as active from public.boosts where user_id=${userId}::uuid and created_at>=date_trunc('month',now() at time zone 'UTC') at time zone 'UTC'`);
      if(used.active) throw new ConflictException('Boost already active');
      if(Number(used.count)>=Number(ent.monthly_boosts)) throw new ForbiddenException('No boosts available');
      const [boost]=await tx.execute(sql`insert into public.boosts(user_id,ends_at) values(${userId}::uuid,now()+interval '30 minutes') returning *`);
      return boost;
    });
  }
}

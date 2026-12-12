import { Body, Controller, Get, Post, Param, Query, UseGuards, NotFoundException, ConflictException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuthGuard, UserId, parse, uuid, boundedLimit } from './common';
import { Database } from './database';
import { pairLock } from './logic';

export const accessible=(userId:string,cid?:string)=>sql`
  from public.conversations c
  join public.profiles a on a.id=c.member_a join public.profiles b on b.id=c.member_b
  where ${userId}::uuid in (c.member_a,c.member_b)
  ${cid?sql`and c.id=${cid}::uuid`:sql``}
  and a.visible and b.visible and a.suspended_at is null and b.suspended_at is null
  and not exists(select 1 from public.blocks x where
    (x.blocker_id=c.member_a and x.blocked_id=c.member_b) or (x.blocker_id=c.member_b and x.blocked_id=c.member_a))`;
@Controller('chat')
@UseGuards(AuthGuard)
export class ChatController {
  constructor(private readonly database:Database){}
  @Get('conversations') async conversations(@UserId() userId:string){
    await this.database.active(userId);
    return this.database.db.execute(sql`
      select c.id,c.created_at,
        case when c.member_a=${userId}::uuid then b.id else a.id end as peer_id,
        case when c.member_a=${userId}::uuid then b.display_name else a.display_name end as peer_name,
        latest.content as last_message, latest.created_at as last_message_at,
        (select count(*)::int from public.messages m
         where m.conversation_id=c.id and m.sender_id<>${userId}::uuid
           and m.created_at>coalesce(receipt.read_at,'-infinity'::timestamptz)) as unread_count
      from public.conversations c
      join public.profiles a on a.id=c.member_a
      join public.profiles b on b.id=c.member_b
      left join lateral (
        select m.content,m.created_at from public.messages m
        where m.conversation_id=c.id order by m.created_at desc,m.id desc limit 1
      ) latest on true
      left join public.message_receipts receipt
        on receipt.conversation_id=c.id and receipt.user_id=${userId}::uuid
      where ${userId}::uuid in (c.member_a,c.member_b)
        and a.visible and b.visible and a.suspended_at is null and b.suspended_at is null
        and not exists(select 1 from public.blocks x where
          (x.blocker_id=c.member_a and x.blocked_id=c.member_b) or
          (x.blocker_id=c.member_b and x.blocked_id=c.member_a))
      order by coalesce(latest.created_at,c.created_at) desc,c.id limit 100`);
  }
  @Get('conversations/:id/messages') async history(@UserId() userId:string,@Param('id') rawId:string,@Query() raw:unknown){
    const cid=parse(uuid,rawId);
    const q=parse(z.object({limit:boundedLimit,before:z.string().datetime({offset:true}).optional(),beforeId:uuid.optional()}).refine(v=>!!v.before===!!v.beforeId,'Cursor requires timestamp and ID'),raw);
    const [conversation]=await this.database.db.execute(sql`select c.id ${accessible(userId,cid)}`);
    if(!conversation) throw new NotFoundException('Conversation unavailable');
    return this.database.db.execute(sql`select id,conversation_id,sender_id,content,gift_id,created_at from public.messages
      where conversation_id=${cid}::uuid ${q.before?sql`and (created_at,id)<(${q.before}::timestamptz,${q.beforeId}::uuid)`:sql``}
      order by created_at desc,id desc limit ${q.limit}`);
  }
  @Post('conversations/:id/messages') async send(@UserId() userId:string,@Param('id') rawId:string,@Body() raw:unknown){
    const cid=parse(uuid,rawId);
    const message=parse(z.object({content:z.string().trim().min(1).max(4000),clientMessageId:uuid}).strict(),raw);
    return this.database.db.transaction(async tx=>{
      const [candidate]=await tx.execute(sql`select c.member_a,c.member_b ${accessible(userId,cid)}`);
      if(!candidate) throw new NotFoundException('Conversation unavailable');
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${pairLock(String(candidate.member_a),String(candidate.member_b))},0))`);
      const [checked]=await tx.execute(sql`select c.member_a,c.member_b ${accessible(userId,cid)}`);
      if(!checked) throw new NotFoundException('Conversation unavailable');
      const [created]=await tx.execute(sql`insert into public.messages(conversation_id,sender_id,client_message_id,content)
        values(${cid}::uuid,${userId}::uuid,${message.clientMessageId}::uuid,${message.content}) on conflict(sender_id,client_message_id) do nothing returning id,conversation_id,sender_id,content,created_at`);
      if(created){
        const peer=checked.member_a===userId?checked.member_b:checked.member_a;
        await tx.execute(sql`insert into public.notifications(user_id,kind,target_id) values(${peer}::uuid,'message',${cid}::uuid)`);
        return created;
      }
      const [saved]=await tx.execute(sql`select id,conversation_id,sender_id,content,created_at from public.messages where sender_id=${userId}::uuid and client_message_id=${message.clientMessageId}::uuid`);
      if(saved.conversation_id!==cid||saved.content!==message.content) throw new ConflictException('Idempotency key already used');
      return saved;
    });
  }
  @Post('conversations/:id/read') async read(@UserId() userId:string,@Param('id') rawId:string){
    const cid=parse(uuid,rawId);
    const [row]=await this.database.db.execute(sql`select c.id ${accessible(userId,cid)}`);
    if(!row) throw new NotFoundException('Conversation unavailable');
    await this.database.db.execute(sql`insert into public.message_receipts(conversation_id,user_id) values(${cid}::uuid,${userId}::uuid)
      on conflict(conversation_id,user_id) do update set read_at=now()`);
    return {ok:true};
  }
}

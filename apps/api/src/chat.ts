import { Body, Controller, Get, Post, Param, Query, UseGuards, NotFoundException, ConflictException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuthGuard, UserId, parse, uuid, boundedLimit } from './common';
import { Database } from './database';
import { pairLock } from './logic';
import { randomUUID } from 'node:crypto';
import { notify } from './notify';
import { entitlementQuery } from './subscriptions';
import { findContact, contactError } from './contact-guard';
import { isDuplicate } from './database';

export const accessible=(userId:string,cid?:string)=>sql`
  from conversations c
  join profiles a on a.id=c.member_a join profiles b on b.id=c.member_b
  where ${userId} in (c.member_a,c.member_b)
  ${cid?sql`and c.id=${cid}`:sql``}
  and a.visible and b.visible and a.suspended_at is null and b.suspended_at is null
  and not exists(select 1 from blocks x where
    (x.blocker_id=c.member_a and x.blocked_id=c.member_b) or (x.blocker_id=c.member_b and x.blocked_id=c.member_a))`;
/** Anti-spam: during its first days a free member may write only a few messages in each conversation. */
export const NEW_MEMBER_DAYS = 7;
export const NEW_MEMBER_MESSAGES = 5;
@Controller('chat')
@UseGuards(AuthGuard)
export class ChatController {
  constructor(private readonly database:Database){}
  @Get('conversations') async conversations(@UserId() userId:string){
    await this.database.active(userId);
    return this.database.db.execute(sql`
      select c.id,c.created_at,
        case when c.member_a=${userId} then b.id else a.id end as peer_id,
        case when c.member_a=${userId} then b.display_name else a.display_name end as peer_name,
        latest.content as last_message, latest.created_at as last_message_at,
        (select count(*) from messages m
         where m.conversation_id=c.id and m.sender_id<>${userId}
           and m.created_at>coalesce(receipt.read_at,'1000-01-01')) as unread_count
      from conversations c
      join profiles a on a.id=c.member_a
      join profiles b on b.id=c.member_b
      left join messages latest on latest.id=(
        select m.id from messages m where m.conversation_id=c.id order by m.created_at desc,m.id desc limit 1
      )
      left join message_receipts receipt
        on receipt.conversation_id=c.id and receipt.user_id=${userId}
      where ${userId} in (c.member_a,c.member_b)
        and a.visible and b.visible and a.suspended_at is null and b.suspended_at is null
        and not exists(select 1 from blocks x where
          (x.blocker_id=c.member_a and x.blocked_id=c.member_b) or
          (x.blocker_id=c.member_b and x.blocked_id=c.member_a))
      order by coalesce(latest.created_at,c.created_at) desc,c.id limit 100`);
  }
  @Get('conversations/:id/messages') async history(@UserId() userId:string,@Param('id') rawId:string,@Query() raw:unknown){
    const cid=parse(uuid,rawId);
    const q=parse(z.object({limit:boundedLimit,before:z.string().datetime({offset:true}).optional(),beforeId:uuid.optional()}).refine(v=>!!v.before===!!v.beforeId,'Cursor requires timestamp and ID'),raw);
    const [conversation]=await this.database.db.execute(sql`select c.id ${accessible(userId,cid)}`);
    if(!conversation) throw new NotFoundException('Conversation unavailable');
    return this.database.db.execute(sql`select id,conversation_id,sender_id,content,gift_id,created_at from messages
      where conversation_id=${cid} ${q.before?sql`and (created_at,id)<(${new Date(q.before)},${q.beforeId})`:sql``}
      order by created_at desc,id desc limit ${q.limit}`);
  }
  @Post('conversations/:id/messages') async send(@UserId() userId:string,@Param('id') rawId:string,@Body() raw:unknown){
    const cid=parse(uuid,rawId);
    const message=parse(z.object({content:z.string().trim().min(1).max(4000),clientMessageId:uuid}).strict(),raw);
    return this.database.db.transaction(async tx=>{
      const [candidate]=await tx.execute(sql`select c.member_a,c.member_b ${accessible(userId,cid)}`);
      if(!candidate) throw new NotFoundException('Conversation unavailable');
      await tx.lock(pairLock(String(candidate.member_a),String(candidate.member_b)));
      const [checked]=await tx.execute(sql`select c.member_a,c.member_b ${accessible(userId,cid)}`);
      if(!checked) throw new NotFoundException('Conversation unavailable');
      const recent=await tx.execute(sql`select content from messages where conversation_id=${cid} and sender_id=${userId} and gift_id is null
        and client_message_id<>${message.clientMessageId} and created_at>now(3)-interval 10 minute order by created_at desc,id desc limit 12`);
      const contact=findContact(message.content,recent.map((m:any)=>String(m.content)));
      if(contact) throw new BadRequestException(contactError[contact]);
      // Daily allowance from the member's plan; the new-member cap applies to free members only.
      await tx.lock('messages:'+userId);
      const [ent]=await tx.execute(entitlementQuery(userId));
      const own=sql`m.sender_id=${userId} and m.gift_id is null and m.client_message_id<>${message.clientMessageId}`;
      const [quota]=await tx.execute(sql`select p.created_at>now(3)-interval ${NEW_MEMBER_DAYS} day as is_new,
        (select count(*) from messages m where ${own} and m.conversation_id=${cid}) as sent_here,
        (select count(*) from messages m where ${own} and m.created_at>=curdate()) as sent_today
        from profiles p where p.id=${userId}`);
      if(ent.plan_id==='free'&&Number(quota.is_new)&&Number(quota.sent_here)>=NEW_MEMBER_MESSAGES) throw new ForbiddenException('New member message limit reached');
      if(ent.daily_messages!=null&&Number(quota.sent_today)>=Number(ent.daily_messages)) throw new ForbiddenException('Daily message limit reached');
      const id=randomUUID();
      let duplicate=false;
      try{
        await tx.execute(sql`insert into messages(id,conversation_id,sender_id,client_message_id,content) values(${id},${cid},${userId},${message.clientMessageId},${message.content})`);
      }catch(error){ if(!isDuplicate(error)) throw error; duplicate=true; }
      if(!duplicate){
        const peer=checked.member_a===userId?checked.member_b:checked.member_a;
        await notify(tx,peer,'message',cid);
        const [created]=await tx.execute(sql`select id,conversation_id,sender_id,content,created_at from messages where id=${id}`);
        return created;
      }
      const [saved]=await tx.execute(sql`select id,conversation_id,sender_id,content,created_at from messages where sender_id=${userId} and client_message_id=${message.clientMessageId}`);
      if(saved.conversation_id!==cid||saved.content!==message.content) throw new ConflictException('Idempotency key already used');
      return saved;
    });
  }
  @Post('conversations/:id/read') async read(@UserId() userId:string,@Param('id') rawId:string){
    const cid=parse(uuid,rawId);
    const [row]=await this.database.db.execute(sql`select c.id ${accessible(userId,cid)}`);
    if(!row) throw new NotFoundException('Conversation unavailable');
    await this.database.db.execute(sql`insert into message_receipts(conversation_id,user_id) values(${cid},${userId})
      on duplicate key update read_at=now(3)`);
    return {ok:true};
  }
}

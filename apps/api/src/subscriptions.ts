import { Body, Controller, Get, Post, Query, UseGuards, ConflictException, NotFoundException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuthGuard, UserId, parse, country, uuid } from './common';
import { Database } from './database';
import { randomUUID } from 'node:crypto';
export const entitlementQuery=(userId:string)=>sql`
  select p.id as plan_id,p.name_ar,p.name_en,p.daily_likes,p.daily_messages,p.reveal_likes,p.monthly_boosts,s.ends_at
  from plans p left join subscriptions s on s.id=(
    select id from subscriptions where user_id=${userId} and starts_at<=now(3) and ends_at>now(3) and revoked_at is null
    order by ends_at desc,id desc limit 1
  ) where p.id=coalesce(s.plan_id,'free')`;
@Controller('subscriptions')
@UseGuards(AuthGuard)
export class SubscriptionController {
  constructor(private readonly database:Database){}
  @Get('plans') async plans(@UserId() userId:string,@Query('country') region:unknown){
    const market=parse(country,region);
    return this.database.db.execute(sql`select p.id,p.name_ar,p.name_en,p.daily_likes,p.daily_messages,p.reveal_likes,p.monthly_boosts,r.currency,r.amount_minor,r.minor_digits
      from plans p join plan_prices r on r.plan_id=p.id where p.active and r.country=${market} order by r.amount_minor`);
  }
  @Get('me') async current(@UserId() userId:string){
    const [entitlements]=await this.database.db.execute(entitlementQuery(userId));
    const requests=await this.database.db.execute(sql`select id,plan_id,amount_minor,currency,minor_digits,status,created_at from subscription_requests where user_id=${userId} order by created_at desc limit 20`);
    return {entitlements,requests};
  }
  @Post('requests') async request(@UserId() userId:string,@Body() raw:unknown){
    await this.database.active(userId);
    const {planId}=parse(z.object({planId:z.enum(['premium','gold'])}).strict(),raw);
    return this.database.db.transaction(async tx=>{
      await tx.lock('billing:'+userId);
      const [ent]=await tx.execute(entitlementQuery(userId));
      if(ent.plan_id!=='free') throw new ConflictException('Your current membership is still active');
      const [pending]=await tx.execute(sql`select id from subscription_requests where user_id=${userId} and status='pending'`);
      if(pending) throw new ConflictException('An existing request is pending');
      const [price]=await tx.execute(sql`select r.* from plan_prices r join plans p on p.id=r.plan_id join profiles u on u.country=r.country where u.id=${userId} and r.plan_id=${planId} and p.active`);
      if(!price) throw new NotFoundException('Plan unavailable in your country');
      const id=randomUUID();
      await tx.execute(sql`insert into subscription_requests(id,user_id,plan_id,amount_minor,currency,minor_digits) values(${id},${userId},${planId},${price.amount_minor},${price.currency},${price.minor_digits})`);
      const [request]=await tx.execute(sql`select id,plan_id,amount_minor,currency,minor_digits,status from subscription_requests where id=${id}`);
      return {...request,paymentMode:'manual_review',message:'No payment has been taken. Await verified billing instructions.'};
    });
  }
  @Post('requests/cancel') async cancel(@UserId() userId:string,@Body() raw:unknown){
    const {requestId}=parse(z.object({requestId:uuid}).strict(),raw);
    const result=await this.database.db.execute(sql`update subscription_requests set status='cancelled',resolved_at=now(3) where id=${requestId} and user_id=${userId} and status='pending'`);
    if(!result.affectedRows) throw new NotFoundException('Pending request not found');
    return {id:requestId,status:'cancelled'};
  }
}

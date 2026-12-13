import { Body, Controller, Get, Post, UseGuards, NotFoundException, ConflictException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuthGuard, UserId, parse, uuid } from './common';
import { Database } from './database';
import { grantCoins } from './coins';
import { randomUUID } from 'node:crypto';
import { notify } from './notify';
@Controller('admin')
@UseGuards(AuthGuard)
export class AdminController {
  constructor(private readonly database:Database){}
  @Get('dashboard') async dashboard(@UserId() userId:string){
    await this.database.admin(userId);
    const [metrics]=await this.database.db.execute(sql`select
      (select count(*) from profiles) profiles,
      (select count(*) from profiles where visible and suspended_at is null) visible_profiles,
      (select count(distinct user_id) from subscriptions where starts_at<=now(3) and ends_at>now(3) and revoked_at is null) paying_users,
      (select count(*) from messages where created_at>=now(3)-interval 24 hour) messages_24h,
      (select count(*) from reports where status='open') open_reports,
      (select count(*) from verification_requests where status='pending') pending_verifications,
      (select count(*) from subscription_requests where status='pending') pending_subscriptions`);
    const revenue=await this.database.db.execute(sql`select currency,minor_digits,cast(sum(amount_minor) as char) as approved_amount_minor from subscription_requests where status='approved' and resolved_at>=date_format(now(3),'%Y-%m-01') group by currency,minor_digits`);
    return {...metrics,revenue};
  }
  @Get('reviews') async reviews(@UserId() userId:string){
    await this.database.admin(userId);
    const db=this.database.db;
    return {
      verifications:await db.execute(sql`select v.id,v.user_id,p.display_name,v.created_at from verification_requests v join profiles p on p.id=v.user_id where v.status='pending' order by v.created_at limit 100`),
      subscriptions:await db.execute(sql`select id,user_id,plan_id,amount_minor,currency,minor_digits,created_at from subscription_requests where status='pending' order by created_at limit 100`),
      reports:await db.execute(sql`select * from reports where status='open' order by created_at limit 100`)
    };
  }
  @Post('verification/review') async verify(@UserId() userId:string,@Body() raw:unknown){
    await this.database.admin(userId);
    const p=parse(z.object({requestId:uuid,decision:z.enum(['approved','rejected'])}).strict(),raw);
    return this.database.db.transaction(async tx=>{
      const changed=await tx.execute(sql`update verification_requests set status=${p.decision},reviewer_id=${userId},reviewed_at=now(3) where id=${p.requestId} and status='pending'`);
      if(!changed.affectedRows) throw new NotFoundException('Pending verification unavailable');
      const [r]=await tx.execute(sql`select user_id,status from verification_requests where id=${p.requestId}`);
      if(p.decision==='approved') await tx.execute(sql`update profiles set verified_at=now(3) where id=${r.user_id} and suspended_at is null`);
      await tx.execute(sql`insert into audit_logs(actor_id,action,target_id) values(${userId},${'verification:'+p.decision},${p.requestId})`);
      await notify(tx,r.user_id,'verification');
      return r;
    });
  }
  @Post('subscription/review') async subscription(@UserId() userId:string,@Body() raw:unknown){
    await this.database.admin(userId);
    const p=parse(z.discriminatedUnion('decision',[
      z.object({requestId:uuid,decision:z.literal('rejected')}).strict(),
      z.object({requestId:uuid,decision:z.literal('approved'),paymentReference:z.string().trim().min(4).max(120),receivedAmountMinor:z.number().int().positive(),currency:z.string().regex(/^[A-Z]{3}$/)}).strict()
    ]),raw);
    return this.database.db.transaction(async tx=>{
      const [request]=await tx.execute(sql`select * from subscription_requests where id=${p.requestId} and status='pending' for update`);
      if(!request) throw new NotFoundException('Pending subscription unavailable');
      if(p.decision==='approved'){
        // Staff must match an externally verified payment, not a user-entered receipt.
        if(request.amount_minor!==p.receivedAmountMinor||request.currency!==p.currency) throw new ConflictException('Payment amount or currency differs');
        const [existing]=await tx.execute(sql`select id from subscription_requests where payment_reference=${p.paymentReference}`);
        if(existing) throw new ConflictException('Payment reference already used');
        await tx.execute(sql`update subscription_requests set status='approved',payment_reference=${p.paymentReference},resolved_at=now(3) where id=${p.requestId}`);
        // MVP: a newly approved plan replaces the current plan for a fresh 30-day period.
        await tx.execute(sql`update subscriptions set revoked_at=now(3) where user_id=${request.user_id} and revoked_at is null and ends_at>now(3)`);
        const subId=randomUUID();
        await tx.execute(sql`insert into subscriptions(id,user_id,plan_id,request_id,ends_at) values(${subId},${request.user_id},${request.plan_id},${p.requestId},now(3)+interval 30 day)`);
        const [plan]=await tx.execute(sql`select monthly_coins from plans where id=${request.plan_id}`);
        await grantCoins(tx,String(request.user_id),Number(plan.monthly_coins),'plan_grant',subId,String(request.plan_id));
      } else await tx.execute(sql`update subscription_requests set status='rejected',resolved_at=now(3) where id=${p.requestId}`);
      await tx.execute(sql`insert into audit_logs(actor_id,action,target_id) values(${userId},${'subscription:'+p.decision},${p.requestId})`);
      await notify(tx,String(request.user_id),'subscription');
      return {id:p.requestId,status:p.decision};
    });
  }
  @Post('report/review') async report(@UserId() userId:string,@Body() raw:unknown){
    await this.database.admin(userId);
    const p=parse(z.object({reportId:uuid,decision:z.enum(['resolved','dismissed','suspend'])}).strict(),raw);
    return this.database.db.transaction(async tx=>{
      const [r]=await tx.execute(sql`select subject_id from reports where id=${p.reportId} and status='open' for update`);
      if(!r) throw new NotFoundException('Open report unavailable');
      await tx.execute(sql`update reports set status=${p.decision==='suspend'?'resolved':p.decision} where id=${p.reportId}`);
      if(p.decision==='suspend') await tx.execute(sql`update profiles set suspended_at=now(3),visible=false,verified_at=null where id=${r.subject_id}`);
      await tx.execute(sql`insert into audit_logs(actor_id,action,target_id) values(${userId},${'report:'+p.decision},${p.reportId})`);
      return {id:p.reportId,status:p.decision};
    });
  }
}

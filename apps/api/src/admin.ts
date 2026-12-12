import { Body, Controller, Get, Post, UseGuards, NotFoundException, ConflictException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuthGuard, UserId, parse, uuid } from './common';
import { Database } from './database';
import { grantCoins } from './coins';
@Controller('admin')
@UseGuards(AuthGuard)
export class AdminController {
  constructor(private readonly database:Database){}
  @Get('dashboard') async dashboard(@UserId() userId:string){
    await this.database.admin(userId);
    const [metrics]=await this.database.db.execute(sql`select
      (select count(*)::int from public.profiles) profiles,
      (select count(*)::int from public.profiles where visible and suspended_at is null) visible_profiles,
      (select count(distinct user_id)::int from public.subscriptions where starts_at<=now() and ends_at>now() and revoked_at is null) paying_users,
      (select count(*)::int from public.messages where created_at>=now()-interval '24 hours') messages_24h,
      (select count(*)::int from public.reports where status='open') open_reports,
      (select count(*)::int from public.verification_requests where status='pending') pending_verifications,
      (select count(*)::int from public.subscription_requests where status='pending') pending_subscriptions`);
    const revenue=await this.database.db.execute(sql`select currency,minor_digits,sum(amount_minor)::text as approved_amount_minor from public.subscription_requests where status='approved' and resolved_at>=date_trunc('month',now()) group by currency,minor_digits`);
    return {...metrics,revenue};
  }
  @Get('reviews') async reviews(@UserId() userId:string){
    await this.database.admin(userId);
    const db=this.database.db;
    return {
      verifications:await db.execute(sql`select v.id,v.user_id,p.display_name,v.created_at from public.verification_requests v join public.profiles p on p.id=v.user_id where v.status='pending' order by v.created_at limit 100`),
      subscriptions:await db.execute(sql`select id,user_id,plan_id,amount_minor,currency,minor_digits,created_at from public.subscription_requests where status='pending' order by created_at limit 100`),
      reports:await db.execute(sql`select * from public.reports where status='open' order by created_at limit 100`)
    };
  }
  @Post('verification/review') async verify(@UserId() userId:string,@Body() raw:unknown){
    await this.database.admin(userId);
    const p=parse(z.object({requestId:uuid,decision:z.enum(['approved','rejected'])}).strict(),raw);
    return this.database.db.transaction(async tx=>{
      const [r]=await tx.execute(sql`update public.verification_requests set status=${p.decision},reviewer_id=${userId}::uuid,reviewed_at=now()
      where id=${p.requestId}::uuid and status='pending' returning user_id,status`);
      if(!r) throw new NotFoundException('Pending verification unavailable');
      if(p.decision==='approved') await tx.execute(sql`update public.profiles set verified_at=now() where id=${r.user_id}::uuid and suspended_at is null`);
      await tx.execute(sql`insert into public.audit_logs(actor_id,action,target_id) values(${userId}::uuid,${'verification:'+p.decision},${p.requestId}::uuid)`);
      await tx.execute(sql`insert into public.notifications(user_id,kind) values(${r.user_id}::uuid,'verification')`);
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
      const [request]=await tx.execute(sql`select * from public.subscription_requests where id=${p.requestId}::uuid and status='pending' for update`);
      if(!request) throw new NotFoundException('Pending subscription unavailable');
      if(p.decision==='approved'){
        // Staff must match an externally verified payment, not a user-entered receipt.
        if(request.amount_minor!==p.receivedAmountMinor||request.currency!==p.currency) throw new ConflictException('Payment amount or currency differs');
        const [existing]=await tx.execute(sql`select id from public.subscription_requests where payment_reference=${p.paymentReference}`);
        if(existing) throw new ConflictException('Payment reference already used');
        await tx.execute(sql`update public.subscription_requests set status='approved',payment_reference=${p.paymentReference},resolved_at=now() where id=${p.requestId}::uuid`);
        // MVP: a newly approved plan replaces the current plan for a fresh 30-day period.
        await tx.execute(sql`update public.subscriptions set revoked_at=now() where user_id=${request.user_id}::uuid and revoked_at is null and ends_at>now()`);
        const [sub]=await tx.execute(sql`insert into public.subscriptions(user_id,plan_id,request_id,ends_at) values(${request.user_id}::uuid,${request.plan_id},${p.requestId}::uuid,now()+interval '30 days') returning id`);
        const [plan]=await tx.execute(sql`select monthly_coins from public.plans where id=${request.plan_id}`);
        await grantCoins(tx,String(request.user_id),Number(plan.monthly_coins),'plan_grant',String(sub.id),String(request.plan_id));
      } else await tx.execute(sql`update public.subscription_requests set status='rejected',resolved_at=now() where id=${p.requestId}::uuid`);
      await tx.execute(sql`insert into public.audit_logs(actor_id,action,target_id) values(${userId}::uuid,${'subscription:'+p.decision},${p.requestId}::uuid)`);
      await tx.execute(sql`insert into public.notifications(user_id,kind) values(${request.user_id}::uuid,'subscription')`);
      return {id:p.requestId,status:p.decision};
    });
  }
  @Post('report/review') async report(@UserId() userId:string,@Body() raw:unknown){
    await this.database.admin(userId);
    const p=parse(z.object({reportId:uuid,decision:z.enum(['resolved','dismissed','suspend'])}).strict(),raw);
    return this.database.db.transaction(async tx=>{
      const [r]=await tx.execute(sql`update public.reports set status=${p.decision==='suspend'?'resolved':p.decision} where id=${p.reportId}::uuid and status='open' returning subject_id`);
      if(!r) throw new NotFoundException('Open report unavailable');
      if(p.decision==='suspend') await tx.execute(sql`update public.profiles set suspended_at=now(),visible=false,verified_at=null where id=${r.subject_id}::uuid`);
      await tx.execute(sql`insert into public.audit_logs(actor_id,action,target_id) values(${userId}::uuid,${'report:'+p.decision},${p.reportId}::uuid)`);
      return {id:p.reportId,status:p.decision};
    });
  }
}

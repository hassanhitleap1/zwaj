import { Body, Controller, Get, Post, UseGuards, BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuthGuard, UserId, parse, uuid } from './common';
import { Database } from './database';
import { pairLock } from './logic';
@Controller('trust')
@UseGuards(AuthGuard)
export class TrustController {
  constructor(private readonly database:Database){}
  @Post('block') async block(@UserId() userId:string,@Body() raw:unknown){
    await this.database.active(userId);
    const {targetId}=parse(z.object({targetId:uuid}).strict(),raw);
    if(targetId===userId) throw new BadRequestException('Cannot block yourself');
    await this.database.db.transaction(async tx=>{
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${pairLock(userId,targetId)},0))`);
      const [profile]=await tx.execute(sql`select id from public.profiles where id=${targetId}::uuid`);
      if(!profile) throw new NotFoundException('Profile unavailable');
      await tx.execute(sql`insert into public.blocks(blocker_id,blocked_id) values(${userId}::uuid,${targetId}::uuid) on conflict do nothing`);
    });
    return {ok:true};
  }
  @Post('report') async report(@UserId() userId:string,@Body() raw:unknown){
    await this.database.active(userId);
    const p=parse(z.object({targetId:uuid,reason:z.enum(['harassment','fake_profile','spam','underage','other']),details:z.string().trim().max(1000).default('')}).strict(),raw);
    if(p.targetId===userId) throw new BadRequestException('Cannot report yourself');
    const [profile]=await this.database.db.execute(sql`select id from public.profiles where id=${p.targetId}::uuid`);
    if(!profile) throw new NotFoundException('Profile unavailable');
    const [report]=await this.database.db.execute(sql`insert into public.reports(reporter_id,subject_id,reason,details) values(${userId}::uuid,${p.targetId}::uuid,${p.reason},${p.details}) returning id,status`);
    return report;
  }
  @Get('verification') async verification(@UserId() userId:string){
    const [profile]=await this.database.db.execute(sql`select verified_at from public.profiles where id=${userId}::uuid`);
    const [request]=await this.database.db.execute(sql`select id,status,created_at,reviewed_at from public.verification_requests where user_id=${userId}::uuid order by created_at desc limit 1`);
    return {verified:!!profile?.verified_at,request:request??null};
  }
  @Post('verification') async request(@UserId() userId:string){
    await this.database.active(userId);
    return this.database.db.transaction(async tx=>{
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${'verify:'+userId},0))`);
      const [p]=await tx.execute(sql`select verified_at from public.profiles where id=${userId}::uuid`);
      if(p.verified_at) throw new ConflictException('Already verified');
      const [pending]=await tx.execute(sql`select id,status from public.verification_requests where user_id=${userId}::uuid and status='pending'`);
      if(pending) return pending;
      const [request]=await tx.execute(sql`insert into public.verification_requests(user_id) values(${userId}::uuid) returning id,status`);
      return request;
    });
  }
  @Get('notifications') async notifications(@UserId() userId:string){
    return this.database.db.execute(sql`select id,kind,target_id,created_at,read_at from public.notifications where user_id=${userId}::uuid order by created_at desc limit 100`);
  }
  @Post('notifications/read') async read(@UserId() userId:string,@Body() raw:unknown){
    const {id}=parse(z.object({id:uuid}).strict(),raw);
    await this.database.db.execute(sql`update public.notifications set read_at=now() where id=${id}::uuid and user_id=${userId}::uuid`);
    return {ok:true};
  }
}

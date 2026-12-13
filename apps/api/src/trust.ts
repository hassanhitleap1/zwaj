import { Body, Controller, Get, Post, UseGuards, BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuthGuard, UserId, parse, uuid } from './common';
import { Database } from './database';
import { pairLock } from './logic';
import { randomUUID } from 'node:crypto';
@Controller('trust')
@UseGuards(AuthGuard)
export class TrustController {
  constructor(private readonly database:Database){}
  @Post('block') async block(@UserId() userId:string,@Body() raw:unknown){
    await this.database.active(userId);
    const {targetId}=parse(z.object({targetId:uuid}).strict(),raw);
    if(targetId===userId) throw new BadRequestException('Cannot block yourself');
    await this.database.db.transaction(async tx=>{
      await tx.lock(pairLock(userId,targetId));
      const [profile]=await tx.execute(sql`select id from profiles where id=${targetId}`);
      if(!profile) throw new NotFoundException('Profile unavailable');
      await tx.execute(sql`insert into blocks(blocker_id,blocked_id) values(${userId},${targetId}) on duplicate key update blocker_id=blocker_id`);
    });
    return {ok:true};
  }
  @Post('report') async report(@UserId() userId:string,@Body() raw:unknown){
    await this.database.active(userId);
    const p=parse(z.object({targetId:uuid,reason:z.enum(['harassment','fake_profile','spam','underage','other']),details:z.string().trim().max(1000).default('')}).strict(),raw);
    if(p.targetId===userId) throw new BadRequestException('Cannot report yourself');
    const [profile]=await this.database.db.execute(sql`select id from profiles where id=${p.targetId}`);
    if(!profile) throw new NotFoundException('Profile unavailable');
    const id=randomUUID();
    await this.database.db.execute(sql`insert into reports(id,reporter_id,subject_id,reason,details) values(${id},${userId},${p.targetId},${p.reason},${p.details})`);
    return {id,status:'open'};
  }
  @Get('verification') async verification(@UserId() userId:string){
    const [profile]=await this.database.db.execute(sql`select verified_at from profiles where id=${userId}`);
    const [request]=await this.database.db.execute(sql`select id,status,created_at,reviewed_at from verification_requests where user_id=${userId} order by created_at desc limit 1`);
    return {verified:!!profile?.verified_at,request:request??null};
  }
  @Post('verification') async request(@UserId() userId:string){
    await this.database.active(userId);
    return this.database.db.transaction(async tx=>{
      await tx.lock('verify:'+userId);
      const [p]=await tx.execute(sql`select verified_at from profiles where id=${userId}`);
      if(p.verified_at) throw new ConflictException('Already verified');
      const [pending]=await tx.execute(sql`select id,status from verification_requests where user_id=${userId} and status='pending'`);
      if(pending) return pending;
      const id=randomUUID();
      await tx.execute(sql`insert into verification_requests(id,user_id) values(${id},${userId})`);
      return {id,status:'pending'};
    });
  }
  @Get('notifications') async notifications(@UserId() userId:string){
    return this.database.db.execute(sql`select id,kind,target_id,created_at,read_at from notifications where user_id=${userId} order by created_at desc limit 100`);
  }
  @Post('notifications/read') async read(@UserId() userId:string,@Body() raw:unknown){
    const {id}=parse(z.object({id:uuid}).strict(),raw);
    await this.database.db.execute(sql`update notifications set read_at=now(3) where id=${id} and user_id=${userId}`);
    return {ok:true};
  }
}

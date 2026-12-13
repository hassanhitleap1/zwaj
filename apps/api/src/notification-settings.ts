import { Body, Controller, Delete, Get, Param, Post, Put, Query, UseGuards, ConflictException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuthGuard, UserId, parse, uuid } from './common';
import { Database } from './database';
import { randomUUID } from 'node:crypto';

const deviceSchema=z.object({
 platform:z.enum(['android','ios']),
 token:z.string().trim().min(20).max(4096),
 deviceLabel:z.string().trim().max(80).optional(),
 appVersion:z.string().trim().max(60).optional()
}).strict();

const preferencesSchema=z.object({
 messages:z.boolean(),
 matches:z.boolean(),
 likes:z.boolean(),
 verification:z.boolean(),
 subscriptions:z.boolean(),
 marketing:z.boolean(),
 // Optional so older clients that don't send it keep the member's saved choice.
 reminders:z.boolean().optional(),
 showPrivatePreview:z.boolean(),
 quietHoursStart:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable(),
 quietHoursEnd:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable(),
 timezone:z.string().trim().min(3).max(80).refine(value=>{try{new Intl.DateTimeFormat('en-US',{timeZone:value});return true;}catch{return false;}},'Invalid IANA timezone')
}).strict().refine(p=>(p.quietHoursStart===null)===(p.quietHoursEnd===null),{
 message:'Quiet hour start and end must both be set or both be null'
});

@Controller('notification-settings')
@UseGuards(AuthGuard)
export class NotificationSettingsController {
 constructor(private readonly database:Database){}
 @Get('preferences') async preferences(@UserId() userId:string){
  const [row]=await this.database.db.execute(sql`
   select messages,matches,likes,verification,subscriptions,marketing,reminders,show_private_preview as showPrivatePreview,
    time_format(quiet_hours_start,'%H:%i') as quietHoursStart,
    time_format(quiet_hours_end,'%H:%i') as quietHoursEnd,timezone
   from notification_preferences where user_id=${userId}`);
  return row??{messages:true,matches:true,likes:true,verification:true,subscriptions:true,
   marketing:false,reminders:true,showPrivatePreview:false,quietHoursStart:null,quietHoursEnd:null,timezone:'Asia/Amman'};
 }
 @Put('preferences') async savePreferences(@UserId() userId:string,@Body() raw:unknown){
  const p=parse(preferencesSchema,raw);
  await this.database.db.execute(sql`
   insert into notification_preferences(user_id,messages,matches,likes,verification,subscriptions,marketing,reminders,show_private_preview,quiet_hours_start,quiet_hours_end,timezone)
   values(${userId},${p.messages},${p.matches},${p.likes},${p.verification},${p.subscriptions},
    ${p.marketing},${p.reminders ?? true},${p.showPrivatePreview},${p.quietHoursStart},${p.quietHoursEnd},${p.timezone})
   on duplicate key update
    messages=values(messages),matches=values(matches),likes=values(likes),
    verification=values(verification),subscriptions=values(subscriptions),
    marketing=values(marketing),reminders=${p.reminders===undefined?sql`reminders`:sql`values(reminders)`},show_private_preview=values(show_private_preview),
    quiet_hours_start=values(quiet_hours_start),quiet_hours_end=values(quiet_hours_end),
    timezone=values(timezone),updated_at=now(3)`);
  return {ok:true,userId};
 }
 @Post('devices') async registerDevice(@UserId() userId:string,@Body() raw:unknown){
  const p=parse(deviceSchema,raw);
  // Prevent a guessed or stolen token from being silently rebound to another account.
  // A device changing accounts must first unregister its token from the old account.
  // Never return or log the raw push token.
  return this.database.db.transaction(async tx=>{
   await tx.lock('device:'+p.token);
   const [owner]=await tx.execute(sql`select id,user_id from user_devices where push_token_hash=sha2(${p.token},256) for update`);
   if(owner&&owner.user_id!==userId) throw new ConflictException('Push token belongs to another account. Unregister it first.');
   const id=owner?.id??randomUUID();
   if(owner) await tx.execute(sql`update user_devices set platform=${p.platform},device_label=${p.deviceLabel??null},app_version=${p.appVersion??null},
     enabled=true,revoked_at=null,last_seen_at=now(3),updated_at=now(3) where id=${id}`);
   else await tx.execute(sql`insert into user_devices(id,user_id,platform,push_token,device_label,app_version)
     values(${id},${userId},${p.platform},${p.token},${p.deviceLabel??null},${p.appVersion??null})`);
   const [device]=await tx.execute(sql`select id,platform,enabled,last_seen_at from user_devices where id=${id}`);
   return device;
  });
 }
 @Get('devices') async devices(@UserId() userId:string){
  return this.database.db.execute(sql`
   select id,platform,device_label,app_version,enabled,last_seen_at
   from user_devices
   where user_id=${userId} and revoked_at is null order by last_seen_at desc limit 30`);
 }
 @Delete('devices/:id') async revoke(@UserId() userId:string,@Param('id') id:string){
  const deviceId=parse(uuid,id);
  await this.database.db.execute(sql`
   update user_devices set enabled=false,revoked_at=now(3),updated_at=now(3)
   where id=${deviceId} and user_id=${userId} and revoked_at is null`);
  return {ok:true};
 }
 @Get('inbox') async inbox(@UserId() userId:string,@Query('limit') rawLimit?:string,
  @Query('before') rawBefore?:string){
  const limit=Math.min(50,Math.max(1,Number.parseInt(rawLimit||'30',10)||30));
  const before=rawBefore?parse(z.string().datetime({offset:true}),rawBefore):null;
  return this.database.db.execute(sql`
   select id,kind,target_id,created_at,read_at
   from notifications where user_id=${userId}
   ${before?sql`and created_at<${new Date(before)}`:sql``}
   order by created_at desc,id desc limit ${limit}`);
 }
 @Get('unread-count') async unreadCount(@UserId() userId:string){
  const [row]=await this.database.db.execute(sql`
   select count(*) as count from notifications
   where user_id=${userId} and read_at is null`);
  return {count:Number(row.count)};
 }
 @Post('inbox/:id/read') async markRead(@UserId() userId:string,@Param('id') id:string){
  const notificationId=parse(uuid,id);
  await this.database.db.execute(sql`
   update notifications set read_at=coalesce(read_at,now(3))
   where id=${notificationId} and user_id=${userId}`);
  return {ok:true};
 }
}

import { Body, Controller, Delete, Get, Param, Post, Put, Query, UseGuards, ConflictException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuthGuard, UserId, parse, uuid } from './common';
import { Database } from './database';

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
   select messages,matches,likes,verification,subscriptions,marketing,reminders,show_private_preview as "showPrivatePreview",
    to_char(quiet_hours_start,'HH24:MI') as "quietHoursStart",
    to_char(quiet_hours_end,'HH24:MI') as "quietHoursEnd",timezone
   from public.notification_preferences where user_id=${userId}::uuid`);
  return row??{messages:true,matches:true,likes:true,verification:true,subscriptions:true,
   marketing:false,reminders:true,showPrivatePreview:false,quietHoursStart:null,quietHoursEnd:null,timezone:'Asia/Amman'};
 }
 @Put('preferences') async savePreferences(@UserId() userId:string,@Body() raw:unknown){
  const p=parse(preferencesSchema,raw);
  const [row]=await this.database.db.execute(sql`
   insert into public.notification_preferences(user_id,messages,matches,likes,verification,subscriptions,marketing,reminders,show_private_preview,quiet_hours_start,quiet_hours_end,timezone)
   values(${userId}::uuid,${p.messages},${p.matches},${p.likes},${p.verification},${p.subscriptions},
    ${p.marketing},${p.reminders ?? true},${p.showPrivatePreview},${p.quietHoursStart}::time,${p.quietHoursEnd}::time,${p.timezone})
   on conflict(user_id) do update set
    messages=excluded.messages,matches=excluded.matches,likes=excluded.likes,
    verification=excluded.verification,subscriptions=excluded.subscriptions,
    marketing=excluded.marketing,reminders=${p.reminders===undefined?sql`notification_preferences.reminders`:sql`excluded.reminders`},show_private_preview=excluded.show_private_preview,
    quiet_hours_start=excluded.quiet_hours_start,quiet_hours_end=excluded.quiet_hours_end,
    timezone=excluded.timezone,updated_at=now()
   returning user_id`);
  return {ok:true,userId:row.user_id};
 }
 @Post('devices') async registerDevice(@UserId() userId:string,@Body() raw:unknown){
  const p=parse(deviceSchema,raw);
  // Prevent a guessed or stolen token from being silently rebound to another account.
  // A device changing accounts must first unregister its token from the old account.
  // Never return or log the raw push token.
  const [device]=await this.database.db.execute(sql`
   insert into public.user_devices(user_id,platform,push_token,device_label,app_version)
   values(${userId}::uuid,${p.platform},${p.token},${p.deviceLabel??null},${p.appVersion??null})
   on conflict(push_token) do update set platform=excluded.platform,
    device_label=excluded.device_label,app_version=excluded.app_version,
    enabled=true,revoked_at=null,last_seen_at=now(),updated_at=now()
   where public.user_devices.user_id=excluded.user_id
   returning id,platform,enabled,last_seen_at`);
  if(!device) throw new ConflictException('Push token belongs to another account. Unregister it first.');
  return device;
 }
 @Get('devices') async devices(@UserId() userId:string){
  return this.database.db.execute(sql`
   select id,platform,device_label,app_version,enabled,last_seen_at
   from public.user_devices
   where user_id=${userId}::uuid and revoked_at is null order by last_seen_at desc limit 30`);
 }
 @Delete('devices/:id') async revoke(@UserId() userId:string,@Param('id') id:string){
  const deviceId=parse(uuid,id);
  await this.database.db.execute(sql`
   update public.user_devices set enabled=false,revoked_at=now(),updated_at=now()
   where id=${deviceId}::uuid and user_id=${userId}::uuid and revoked_at is null`);
  return {ok:true};
 }
 @Get('inbox') async inbox(@UserId() userId:string,@Query('limit') rawLimit?:string,
  @Query('before') rawBefore?:string){
  const limit=Math.min(50,Math.max(1,Number.parseInt(rawLimit||'30',10)||30));
  const before=rawBefore?parse(z.string().datetime({offset:true}),rawBefore):null;
  return this.database.db.execute(sql`
   select id,kind,target_id,created_at,read_at
   from public.notifications where user_id=${userId}::uuid
   ${before?sql`and created_at<${before}::timestamptz`:sql``}
   order by created_at desc,id desc limit ${limit}`);
 }
 @Get('unread-count') async unreadCount(@UserId() userId:string){
  const [row]=await this.database.db.execute(sql`
   select count(*)::int as count from public.notifications
   where user_id=${userId}::uuid and read_at is null`);
  return {count:Number(row.count)};
 }
 @Post('inbox/:id/read') async markRead(@UserId() userId:string,@Param('id') id:string){
  const notificationId=parse(uuid,id);
  await this.database.db.execute(sql`
   update public.notifications set read_at=coalesce(read_at,now())
   where id=${notificationId}::uuid and user_id=${userId}::uuid`);
  return {ok:true};
 }
}

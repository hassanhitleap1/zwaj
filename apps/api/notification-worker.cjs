'use strict';
require('dotenv/config');
const {sql}=require('drizzle-orm');
const {createDatabase}=require('./dist/database');
const {enqueueEngagementReminders}=require('./dist/reminders');
const {quietHours,enabledForKind,backoffMs,localizedCopy,makeAssertion,loadCredentials}=require('./notification-worker-helpers.cjs');
const required=name=>{if(!process.env[name])throw Error('Missing '+name);return process.env[name];};
const credential=loadCredentials(required('GOOGLE_APPLICATION_CREDENTIALS'));
const {db,close}=createDatabase(required('DATABASE_URL'),{max:3,ssl:process.env.DATABASE_SSL==='true'});
const maxAttempts=6;
let stopping=false,oauth=null;
function delay(ms){return new Promise(resolve=>setTimeout(resolve,ms));}
async function accessToken(){
 if(oauth&&oauth.until>Date.now()+60_000)return oauth.value;
 const body=new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',
 assertion:makeAssertion(credential)});
 const response=await fetch('https://oauth2.googleapis.com/token',{
  method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body,signal:AbortSignal.timeout(10_000)
 });
 if(!response.ok)throw Error('OAuth access-token exchange failed: HTTP '+response.status);
 const data=await response.json();
 if(!data.access_token||typeof data.expires_in!=='number')throw Error('Invalid OAuth access-token response');
 oauth={value:data.access_token,until:Date.now()+data.expires_in*1000};
 return oauth.value;
}
async function sendFcm(token,kind,target){
 const copy=localizedCopy(kind);
 if(!copy)throw Error('Unsupported event kind');
 const response=await fetch('https://fcm.googleapis.com/v1/projects/'+encodeURIComponent(credential.project_id)+'/messages:send',{
  method:'POST',headers:{authorization:'Bearer '+await accessToken(),'content-type':'application/json'},
  body:JSON.stringify({message:{
   token,
   notification:{title:'سَكَن · SAKAN',body:copy.ar},
   data:{type:kind,...(target?{targetId:String(target)}:{})},
   android:{priority:'normal',notification:{channel_id:'sakan_updates'}},
   apns:{headers:{'apns-priority':'5'},payload:{aps:{'content-available':1}}}
  }}),signal:AbortSignal.timeout(10_000)
 });
 let responseData={};try{responseData=await response.json();}catch{}
 if(response.ok)return {ok:true,name:String(responseData.name||'')};
 const details=responseData?.error?.details||[];
 const codes=details.map(d=>d.errorCode).filter(Boolean);
 if(codes.includes('UNREGISTERED')||codes.includes('SENDER_ID_MISMATCH'))
  return {ok:false,invalid:true};
 if(response.status===401)oauth=null;
 return {ok:false,retry:true,status:response.status};
}
async function claim(){
 return db.transaction(async tx=>{
  // One claimer at a time: MariaDB 10.4 has no "for update skip locked".
  await tx.lock('outbox:claim');
  // Crash recovery. A stuck claim gets retried; delivery ledger avoids repeats
  // after successfully persisted provider acceptance.
  await tx.execute(sql`update notification_outbox set status='pending',claimed_at=null,
   next_attempt_at=now(3),updated_at=now(3)
   where status='processing' and claimed_at<now(3)-interval 5 minute`);
  const rows=await tx.execute(sql`select id from notification_outbox
   where status='pending' and next_attempt_at<=now(3)
   order by next_attempt_at,id limit 1 for update`);
  if(!rows.length)return null;
  await tx.execute(sql`update notification_outbox
   set status='processing',claimed_at=now(3),attempts=attempts+1,updated_at=now(3)
   where id=${rows[0].id}`);
  const [row]=await tx.execute(sql`select id,user_id,kind,target_id,attempts from notification_outbox where id=${rows[0].id}`);
  return row;
 });
}
async function finish(item,status,error=null){
 await db.execute(sql`update notification_outbox set status=${status},claimed_at=null,
  last_error=${error},updated_at=now(3) where id=${item.id}`);
}
async function reschedule(item,message){
 const error=String(message||'Temporary provider failure').slice(0,400);
 if(item.attempts>=maxAttempts)return finish(item,'failed',error);
 const wait=backoffMs(item.attempts);
 await db.execute(sql`update notification_outbox
  set status='pending',claimed_at=null,last_error=${error},updated_at=now(3),
  next_attempt_at=now(3)+interval ${wait*1000} microsecond
  where id=${item.id}`);
}
async function eligibleUser(item){
 const [user]=await db.execute(sql`select p.id from profiles p
  where p.id=${item.user_id} and p.visible and p.suspended_at is null`);
 if(!user)return false;
 if(['message','match','reminder','gift'].includes(item.kind)&&item.target_id){
  const [allowed]=await db.execute(sql`select c.id from conversations c
   join profiles a on a.id=c.member_a join profiles b on b.id=c.member_b
   where c.id=${item.target_id} and ${item.user_id} in (c.member_a,c.member_b)
    and a.visible and b.visible and a.suspended_at is null and b.suspended_at is null
    and not exists(select 1 from blocks x where
      (x.blocker_id=c.member_a and x.blocked_id=c.member_b) or
      (x.blocker_id=c.member_b and x.blocked_id=c.member_a))`);
  return !!allowed;
 }
 return true;
}
async function deliver(item){
 if(!localizedCopy(item.kind))return finish(item,'skipped','Unsupported kind');
 if(!await eligibleUser(item))return finish(item,'skipped','Recipient or conversation unavailable');
 const [p]=await db.execute(sql`select messages,matches,likes,verification,subscriptions,marketing,reminders,
  timezone,time_format(quiet_hours_start,'%H:%i') as quiet_start,
  time_format(quiet_hours_end,'%H:%i') as quiet_end
  from notification_preferences where user_id=${item.user_id}`);
 if(!enabledForKind(p,item.kind))return finish(item,'skipped','Opted out');
 if(p?.quiet_start&&p?.quiet_end&&quietHours(new Date(),p.timezone,p.quiet_start,p.quiet_end)){
  return rescheduleQuiet(item);
 }
 const devices=await db.execute(sql`select id,push_token from user_devices
  where user_id=${item.user_id} and enabled=true and revoked_at is null
  order by last_seen_at desc limit 30`);
 if(!devices.length)return finish(item,'skipped','No eligible devices');
 let retry=false;
 for(const device of devices){
  // Avoid repeat delivery on retries when provider accepted the first request.
  await db.execute(sql`insert into notification_deliveries(outbox_id,device_id)
   values(${item.id},${device.id}) on duplicate key update updated_at=now(3)`);
  const [record]=await db.execute(sql`select status from notification_deliveries where outbox_id=${item.id} and device_id=${device.id}`);
  if(record.status==='accepted'||record.status==='invalid')continue;
  try{
   const result=await sendFcm(device.push_token,item.kind,item.target_id);
   if(result.ok){
    await db.execute(sql`update notification_deliveries
     set status='accepted',attempts=attempts+1,provider_message_id=${result.name},
     last_error=null,updated_at=now(3)
     where outbox_id=${item.id} and device_id=${device.id}`);
   }else if(result.invalid){
    await db.transaction(async tx=>{
     await tx.execute(sql`update user_devices set enabled=false,revoked_at=now(3),updated_at=now(3)
      where id=${device.id}`);
     await tx.execute(sql`update notification_deliveries
      set status='invalid',attempts=attempts+1,last_error='Token unregistered',
      updated_at=now(3) where outbox_id=${item.id} and device_id=${device.id}`);
    });
   }else{
    retry=true;
    await db.execute(sql`update notification_deliveries
     set status='failed',attempts=attempts+1,last_error=${'FCM HTTP '+result.status},
     updated_at=now(3) where outbox_id=${item.id} and device_id=${device.id}`);
   }
  }catch(err){
   retry=true;
   await db.execute(sql`update notification_deliveries set status='failed',attempts=attempts+1,
    last_error='Network/provider failure',updated_at=now(3)
    where outbox_id=${item.id} and device_id=${device.id}`);
  }
 }
 if(retry)await reschedule(item,'Temporary push delivery failures');
 else await finish(item,'delivered');
}
async function rescheduleQuiet(item){
 // Quiet-hours deferral is not a delivery attempt, so reset attempts.
 await db.execute(sql`update notification_outbox
  set status='pending',claimed_at=null,attempts=greatest(attempts-1,0),
  next_attempt_at=now(3)+interval 15 minute,updated_at=now(3)
  where id=${item.id}`);
}
// Reminders about real waiting conversations (see src/reminders.ts); every 15 minutes.
const REMINDER_INTERVAL_MS=15*60_000;
let lastReminderRun=0;
async function enqueueReminders(){
 if(Date.now()-lastReminderRun<REMINDER_INTERVAL_MS)return;
 lastReminderRun=Date.now();
 try{await enqueueEngagementReminders(db);}
 catch{console.error('Reminder enqueue failed');}
}
async function main(){
 console.log('SAKAN notification worker started');
 while(!stopping){
  let item=null;
  try{
   await enqueueReminders();
   item=await claim();
   if(item)await deliver(item);
   else await delay(1500);
  }catch(err){
   // Log non-sensitive diagnostics, never raw provider errors, tokens or message content.
   console.error('Notification worker cycle failed');
   if(item){try{await reschedule(item,'Worker processing failure');}catch{}}
   await delay(3000);
  }
 }
 await close();
}
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{stopping=true;});
main().catch(()=>{console.error('Notification worker stopped unexpectedly');process.exitCode=1;});

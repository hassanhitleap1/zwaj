const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const {drizzle}=require('drizzle-orm/pglite');
const {sql}=require('drizzle-orm');
const {NotificationSettingsController}=require('../dist/notification-settings');
const A='00000000-0000-4000-8000-000000000001';
const B='00000000-0000-4000-8000-000000000002';
let pg,db,controller;
const adapt=driver=>({execute:async q=>(await driver.execute(q)).rows});
before(async()=>{
 pg=new PGlite();
 await pg.exec(`create role anon;create role authenticated;create schema auth;
 create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 grant usage on schema auth to authenticated;`);
 await pg.exec(readFileSync('../../supabase/migrations/202612120001_core.sql','utf8'));
 await pg.exec(readFileSync('../../supabase/migrations/202612120004_notifications_performance.sql','utf8'));
 await pg.exec(readFileSync('../../supabase/migrations/202612120007_daily_habits.sql','utf8'));
 db=adapt(drizzle(pg));
 await db.execute(sql`insert into auth.users(id) values (${A}::uuid),(${B}::uuid)`);
 // notifications.user_id references profiles, so the test users need profiles.
 await db.execute(sql`insert into public.profiles(id,display_name,birth_date,gender,country,city) values
  (${A}::uuid,'Test A','1995-01-01','male','JO','Amman'),(${B}::uuid,'Test B','1996-01-01','female','JO','Amman')`);
 controller=new NotificationSettingsController({db});
});
after(async()=>pg?.close());
test('notification preferences default to private marketing-off settings',async()=>{
 const p=await controller.preferences(A);
 assert.equal(p.marketing,false);
 assert.equal(p.showPrivatePreview,false);
 assert.equal(p.messages,true);
});
test('notification preference update validates quiet hours',async()=>{
 const p={messages:true,matches:true,likes:false,verification:true,subscriptions:true,marketing:false,
  showPrivatePreview:false,quietHoursStart:'23:00',quietHoursEnd:'07:00',timezone:'Asia/Amman'};
 assert.equal((await controller.savePreferences(A,p)).ok,true);
 const saved=await controller.preferences(A);
 assert.equal(saved.quietHoursStart,'23:00');
 assert.equal(saved.likes,false);
 await assert.rejects(()=>controller.savePreferences(A,{...p,quietHoursEnd:null}),e=>e.status===400);
 await controller.savePreferences(A,{...p,reminders:false});
 await controller.savePreferences(A,p);
 assert.equal((await controller.preferences(A)).reminders,false,'omitting reminders keeps the saved choice');
});
test('device records cannot be listed or revoked by another user',async()=>{
 const token='fcm-token-test-abcdefghijklmnopqrstuvwxyz1234567890';
 const device=await controller.registerDevice(A,{platform:'android',token});
 assert.equal(device.platform,'android');
 assert.equal((await controller.devices(A)).length,1);
 assert.equal((await controller.devices(B)).length,0);
 await controller.revoke(B,device.id);
 assert.equal((await controller.devices(A)).length,1);
 await controller.revoke(A,device.id);
 assert.equal((await controller.devices(A)).length,0);
 assert.equal((await controller.registerDevice(A,{platform:'ios',token})).platform,'ios');
});
test('outbox event is atomic with persisted notification and unique per notification',async()=>{
 await db.execute(sql`insert into public.notifications(user_id,kind) values(${A}::uuid,'message')`);
 const events=await db.execute(sql`select n.id,o.notification_id,o.status from public.notifications n
  join public.notification_outbox o on o.notification_id=n.id
  where n.user_id=${A}::uuid`);
 assert.equal(events.length,1);
 assert.equal(events[0].status,'pending');
 assert.equal((await controller.unreadCount(A)).count,1);
 await controller.markRead(A,events[0].id);
 assert.equal((await controller.unreadCount(A)).count,0);
 await db.execute(sql`insert into public.notification_outbox(notification_id,user_id,kind)
  values(${events[0].id}::uuid,${A}::uuid,'message') on conflict(notification_id) do nothing`);
 assert.equal((await db.execute(sql`select id from public.notification_outbox`)).length,1);
});

test('another account cannot take ownership of a registered push token',async()=>{
 const token='fcm-ownership-test-abcdefghijklmnopqrstuvwxyz0000';
 await controller.registerDevice(A,{platform:'android',token});
 await assert.rejects(()=>controller.registerDevice(B,{platform:'android',token}),error=>error.status===409);
 assert.equal((await controller.devices(B)).length,0);
});
test('notification timezone must exist in IANA registry',async()=>{
 const p={messages:true,matches:true,likes:true,verification:true,subscriptions:true,marketing:false,
 showPrivatePreview:false,quietHoursStart:null,quietHoursEnd:null,timezone:'Mars/Olympus'};
 await assert.rejects(()=>controller.savePreferences(A,p),error=>error.status===400);
});

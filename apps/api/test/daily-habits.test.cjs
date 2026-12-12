// Daily check-in coins and streaks, daily picks, the "today" summary and honest reminders.
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const {drizzle}=require('drizzle-orm/pglite');
const {sql}=require('drizzle-orm');
const {EngagementController,AdminEngagementController,choosePicks,dayIn,previousDay}=require('../dist/engagement');
const {CoinsController}=require('../dist/coins');
const {DiscoveryController}=require('../dist/discovery');
const {ChatController}=require('../dist/chat');

const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const M=id(1),ADMIN=id(99);
const W=[id(2),id(3),id(4),id(5),id(6),id(7),id(8),id(9)];
let pg,db,eng,adminEng,coins,discovery,chat;
const adapt=d=>({execute:async q=>(await d.execute(q)).rows,transaction:fn=>d.transaction(tx=>fn(adapt(tx)))});
const status=e=>e?.status??e?.getStatus?.();
const reminders=async()=>Number((await db.execute(sql`select public.enqueue_engagement_reminders() as n`))[0].n);

before(async()=>{
  pg=new PGlite();
  await pg.exec(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;grant usage on schema auth to authenticated;`);
  for(const f of ['202612120001_core.sql','202612120004_notifications_performance.sql','202612120006_coins_payments.sql','202612120007_daily_habits.sql','202612120008_gifts_withdrawals.sql'])
    await pg.exec(readFileSync('../../supabase/migrations/'+f,'utf8'));
  db=adapt(drizzle(pg));
  for(const u of [M,ADMIN,...W])await db.execute(sql`insert into auth.users values(${u}::uuid)`);
  await db.execute(sql`insert into public.profiles(id,display_name,birth_date,gender,country,city) values(${M}::uuid,'Omar','1994-01-01','male','JO','Amman'),(${ADMIN}::uuid,'Staff','1990-01-01','male','JO','Amman')`);
  for(const [i,w] of W.entries())await db.execute(sql`insert into public.profiles(id,display_name,birth_date,gender,country,city) values(${w}::uuid,${'Woman '+i},'1996-01-01','female','JO','Amman')`);
  await db.execute(sql`insert into public.admins values(${ADMIN}::uuid)`);
  const ctx={db,
    active:async u=>{if(!(await db.execute(sql`select 1 from profiles where id=${u}::uuid and visible and suspended_at is null`)).length)throw Object.assign(new Error('inactive'),{status:403});},
    admin:async u=>{if(!(await db.execute(sql`select 1 from admins where user_id=${u}::uuid`)).length)throw Object.assign(new Error('not admin'),{status:403});}};
  eng=new EngagementController(ctx);adminEng=new AdminEngagementController(ctx);coins=new CoinsController(ctx);discovery=new DiscoveryController(ctx);chat=new ChatController(ctx);
});
after(async()=>pg?.close());

test('day helpers follow the member time zone',()=>{
  const at=new Date('2026-12-12T22:30:00Z');
  assert.equal(dayIn('Asia/Amman',at),'2026-12-13');
  assert.equal(dayIn('UTC',at),'2026-12-12');
  assert.equal(previousDay('2026-03-01'),'2026-02-28');
  const picks=choosePicks(M,'2026-12-12',W,3);
  assert.deepEqual(choosePicks(M,'2026-12-12',[...W].reverse(),3),picks,'stable regardless of input order');
  assert.equal(new Set(picks).size,3);
});

test('check-in pays once a day, keeps a streak and adds the bonus on the 7th day',async()=>{
  const today=dayIn('Asia/Amman');
  let summary=await eng.today(M);
  assert.equal(summary.checkedIn,false);assert.equal(summary.nextReward,2);assert.equal(summary.checkInsToBonus,7);
  const first=await eng.checkIn(M);
  assert.deepEqual([first.alreadyCheckedIn,first.streak,first.coinsEarned,first.balance],[false,1,2,2]);
  const again=await eng.checkIn(M);
  assert.equal(again.alreadyCheckedIn,true);
  assert.equal((await coins.wallet(M)).balance,2,'second check-in the same day pays nothing');
  summary=await eng.today(M);
  assert.equal(summary.checkedIn,true);assert.equal(summary.nextReward,null);assert.equal(summary.streak,1);

  // Pretend the last six days were check-ins, ending yesterday, so today is day 7.
  await db.execute(sql`delete from public.daily_checkins where user_id=${M}::uuid`);
  let d=today;for(let s=6;s>=1;s--){d=previousDay(d);await db.execute(sql`insert into public.daily_checkins values(${M}::uuid,${d}::date,${s},2,now())`);}
  summary=await eng.today(M);
  assert.equal(summary.streak,6);assert.equal(summary.nextReward,7);assert.equal(summary.checkInsToBonus,1);
  const bonus=await eng.checkIn(M);
  assert.deepEqual([bonus.streak,bonus.coinsEarned,bonus.streakBonus],[7,7,5]);
});

test('a missed day resets the streak',async()=>{
  const today=dayIn('Asia/Amman');
  await db.execute(sql`delete from public.daily_checkins where user_id=${W[0]}::uuid`);
  await db.execute(sql`insert into public.daily_checkins values(${W[0]}::uuid,${previousDay(previousDay(today))}::date,5,2,now())`);
  assert.equal((await eng.today(W[0])).streak,0);
  assert.equal((await eng.checkIn(W[0])).streak,1);
});

test('daily picks are stable for the day and drop people who become unavailable',async()=>{
  const first=await eng.dailyPicks(M);
  assert.equal(first.picks.length,5);
  assert.ok(first.picks.every(p=>W.includes(p.id)));
  const second=await eng.dailyPicks(M);
  assert.deepEqual(second.picks.map(p=>p.id),first.picks.map(p=>p.id));
  const hidden=first.picks[0].id;
  await db.execute(sql`insert into public.blocks(blocker_id,blocked_id) values(${hidden}::uuid,${M}::uuid)`);
  const third=await eng.dailyPicks(M);
  assert.equal(third.picks.length,4);assert.ok(!third.picks.some(p=>p.id===hidden));
  await discovery.like(M,{targetId:third.picks[0].id});
  assert.equal((await eng.dailyPicks(M)).picks[0].liked,true);
});

test('reminders cover only real waiting conversations, once each, within the daily cap and opt-outs',async()=>{
  // Two mutual matches for M: one silent for 2 days, one where W[3] wrote and M has not replied.
  for(const w of [W[2],W[3],W[4]]){await discovery.like(M,{targetId:w});await discovery.like(w,{targetId:M});}
  const convs=await chat.conversations(M);
  const conv=w=>convs.find(c=>c.peer_id===w).id;
  await db.execute(sql`update public.conversations set created_at=now()-interval '2 days' where id in (${conv(W[2])}::uuid,${conv(W[3])}::uuid,${conv(W[4])}::uuid)`);
  await chat.send(W[3],conv(W[3]),{content:'Salam, how are you?',clientMessageId:'aaaaaaaa-aaaa-4aaa-8aaa-000000000001'});
  await db.execute(sql`update public.messages set created_at=now()-interval '30 hours' where conversation_id=${conv(W[3])}::uuid`);
  // A fresh match (W[4] conversation) gets a reply right away: nothing to remind about for W[4]'s side after M answers.
  await chat.send(M,conv(W[4]),{content:'Salam!',clientMessageId:'aaaaaaaa-aaaa-4aaa-8aaa-000000000002'});

  const summary=await eng.today(M);
  assert.equal(summary.newMatches,1);assert.equal(summary.repliesWaiting,1);

  await db.execute(sql`update public.notification_preferences set reminders=false where user_id=${W[2]}::uuid`);
  await db.execute(sql`insert into public.notification_preferences(user_id,reminders) values(${W[2]}::uuid,false) on conflict(user_id) do update set reminders=false`);
  const n=await reminders();
  const rows=await db.execute(sql`select user_id,reason,conversation_id from public.reminder_log order by user_id,reason`);
  // M: silent match with W[2] + unanswered message from W[3] (cap 2). W[2] opted out. W[4]'s fresh message is not 24h old.
  assert.equal(n,2);
  assert.deepEqual(rows.map(r=>[r.user_id,r.reason]).sort(),[[M,'no_first_message'],[M,'reply_waiting']].sort());
  const notes=await db.execute(sql`select kind,target_id from public.notifications where user_id=${M}::uuid and kind='reminder'`);
  assert.equal(notes.length,2);
  assert.equal(await reminders(),0,'never repeats the same reminder');

  await db.execute(sql`update public.engagement_settings set reminders_enabled=false`);
  await db.execute(sql`delete from public.reminder_log`);
  assert.equal(await reminders(),0,'admin switch turns reminders off');
  await db.execute(sql`update public.engagement_settings set reminders_enabled=true`);
});

test('admin can tune rewards and reminders; members cannot',async()=>{
  const body={checkinCoins:3,streakBonusEvery:5,streakBonusCoins:10,dailyPicks:4,remindersEnabled:true,reminderAfterHours:12,maxRemindersPerDay:1};
  await assert.rejects(()=>adminEng.save(M,body),e=>status(e)===403);
  await assert.rejects(()=>adminEng.save(ADMIN,{...body,checkinCoins:-1}),e=>status(e)===400);
  await adminEng.save(ADMIN,body);
  const o=await adminEng.overview(ADMIN);
  assert.equal(o.settings.checkin_coins,3);assert.equal(o.settings.max_reminders_per_day,1);
  assert.ok(o.stats.checkins_today>=2);
});

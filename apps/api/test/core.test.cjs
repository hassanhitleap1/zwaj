const {test, before, after} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {PGlite} = require('@electric-sql/pglite');
const {drizzle} = require('drizzle-orm/pglite');
const {sql} = require('drizzle-orm');
const {ProfileController}=require('../dist/profiles');
const {DiscoveryController}=require('../dist/discovery');
const {ChatController}=require('../dist/chat');
const {TrustController}=require('../dist/trust');
const {SubscriptionController}=require('../dist/subscriptions');
const {AdminController}=require('../dist/admin');
const {canonicalPair,toMinor}=require('../dist/logic');

const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002',C='00000000-0000-4000-8000-000000000003',ADMIN='00000000-0000-4000-8000-000000000004';
const messageId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
let pg,db,profiles,discovery,chat,trust,billing,admin,conversationId;
const rowSet=r=>r.rows;
// Adapt PGlite's results to the production postgres-js row-array shape.
function adapt(driver){
  return {execute:async q=>rowSet(await driver.execute(q)),transaction:fn=>driver.transaction(tx=>fn(adapt(tx)))};
}
before(async()=>{
  pg=new PGlite();
  await pg.exec(`
    create role anon; create role authenticated; create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema auth to authenticated;
    create schema storage;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit integer,allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
    alter table storage.objects enable row level security;
    grant usage on schema storage to authenticated;
    grant select,insert,update,delete on storage.objects to authenticated;
  `);
  await pg.exec(readFileSync('../../supabase/migrations/202612120001_core.sql','utf8'));
  await pg.exec(readFileSync('../../supabase/migrations/202612120002_private_photos.sql','utf8'));
  await pg.exec(readFileSync('../../supabase/migrations/202612120006_coins_payments.sql','utf8'));
  await pg.exec(readFileSync('../../supabase/migrations/202612120004_notifications_performance.sql','utf8'));
  await pg.exec(readFileSync('../../supabase/migrations/202612120007_daily_habits.sql','utf8'));
  await pg.exec(readFileSync('../../supabase/migrations/202612120008_gifts_withdrawals.sql','utf8'));
  db=adapt(drizzle(pg));
  for(const id of [A,B,C,ADMIN])await db.execute(sql`insert into auth.users values(${id}::uuid)`);
  await db.execute(sql`insert into public.admins values(${ADMIN}::uuid)`);
  const ctx={db,active:async id=>{const rows=await db.execute(sql`select id from profiles where id=${id}::uuid and visible and suspended_at is null`); if(!rows.length)throw new Error('inactive');},admin:async id=>{const rows=await db.execute(sql`select user_id from admins where user_id=${id}::uuid`);if(!rows.length)throw new Error('not admin');}};
  profiles=new ProfileController(ctx);discovery=new DiscoveryController(ctx);chat=new ChatController(ctx);trust=new TrustController(ctx);billing=new SubscriptionController(ctx);admin=new AdminController(ctx);
});
after(async()=>{await pg.close();});
test('canonical pair and currency minor units',()=>{assert.deepEqual(canonicalPair(B,A),[A,B]);assert.throws(()=>canonicalPair(A,A));assert.equal(toMinor(4.99,3),4990);});
test('profiles, adult validation and mutual preferences',async()=>{
  const base={birthDate:'1996-01-01',country:'JO',city:'Amman',interests:['Travel']};
  await profiles.put(A,{...base,displayName:'Ahmad',gender:'male'});
  await profiles.put(B,{...base,displayName:'Sara',gender:'female'});
  await profiles.put(C,{...base,displayName:'Leen',gender:'female',country:'SA'});
  await assert.rejects(()=>profiles.put(C,{...base,displayName:'Test',gender:'female',birthDate:new Date().toISOString().slice(0,10)}));
  await profiles.preferences(A,{minAge:18,maxAge:65,countries:['JO']});
  const list=await discovery.recommend(A,10);
  assert.equal(list.length,1);assert.equal(list[0].id,B);assert.equal(list[0].birth_date,undefined);
  assert.equal(list[0].recommendation_score,90);
});
test('free users see real like counts, mutual interest creates a single chat',async()=>{
  assert.equal((await discovery.like(A,{targetId:B})).matched,false);
  const likes=await discovery.received(B);
  assert.equal(likes.count,1);assert.equal(likes.locked,true);assert.deepEqual(likes.people,[]);
  const match=await discovery.like(B,{targetId:A});
  assert.equal(match.matched,true);conversationId=match.conversationId;
  assert.equal((await discovery.like(B,{targetId:A})).conversationId,conversationId);
  assert.equal((await chat.conversations(A)).length,1);
});
test('chat membership, idempotency, unread count and durable read receipt',async()=>{
  await assert.rejects(()=>chat.send(C,conversationId,{content:'unauthorized',clientMessageId:messageId}),e=>e.status===404);
  const sent=await chat.send(A,conversationId,{content:'مرحبا',clientMessageId:messageId});
  assert.equal((await chat.send(A,conversationId,{content:'مرحبا',clientMessageId:messageId})).id,sent.id);
  await assert.rejects(()=>chat.send(A,conversationId,{content:'different',clientMessageId:messageId}),e=>e.status===409);
  assert.equal((await chat.history(B,conversationId,{})).length,1);
  assert.equal((await chat.conversations(B))[0].unread_count,1);
  await chat.read(B,conversationId);
  assert.equal((await chat.conversations(B))[0].unread_count,0);
});
test('private photos require owner or explicit mutual-match permission',async()=>{
  await pg.exec('set role authenticated');
  await pg.query("select set_config('request.jwt.claim.sub',$1,false)",[A]);
  await pg.query("insert into storage.objects(bucket_id,name) values('profile-photos',$1)",[A+'/avatar.jpg']);
  await assert.rejects(()=>pg.query("insert into storage.objects(bucket_id,name) values('profile-photos',$1)",[B+'/avatar.jpg']),/row-level security/);
  assert.equal((await pg.query("select id from storage.objects")).rows.length,1);
  await pg.query("select set_config('request.jwt.claim.sub',$1,false)",[B]);
  assert.equal((await pg.query("select id from storage.objects")).rows.length,0);
  await pg.exec('reset role');
  await profiles.photoVisibility(A,{visibility:'matches'});
  await pg.exec('set role authenticated');
  assert.equal((await pg.query("select id from storage.objects")).rows.length,1);
  await pg.query("select set_config('request.jwt.claim.sub',$1,false)",[C]);
  assert.equal((await pg.query("select id from storage.objects")).rows.length,0);
  await pg.exec('reset role');
});
test('RLS prevents outsider read and all direct writes; block revokes chat access',async()=>{
  await pg.exec("set role authenticated");
  await pg.query("select set_config('request.jwt.claim.sub',$1,false)",[C]);
  assert.equal((await pg.query('select id from public.messages')).rows.length,0);
  await pg.query("select set_config('request.jwt.claim.sub',$1,false)",[B]);
  assert.equal((await pg.query('select id from public.messages')).rows.length,1);
  await assert.rejects(()=>pg.query('delete from public.messages'),/permission denied/);
  await pg.exec('reset role');
  await trust.block(B,{targetId:A});
  await assert.rejects(()=>chat.history(A,conversationId,{}),e=>e.status===404);
  await pg.exec('set role authenticated');
  await pg.query("select set_config('request.jwt.claim.sub',$1,false)",[A]);
  assert.equal((await pg.query('select id from public.messages')).rows.length,0);
  await pg.query("select set_config('request.jwt.claim.sub',$1,false)",[B]);
  assert.equal((await pg.query("select id from storage.objects")).rows.length,0);
  await pg.exec('reset role');
});
test('plans, manual review, no payment self-grant, boosts and audit',async()=>{
  assert.equal((await billing.current(A)).entitlements.plan_id,'free');
  assert.equal((await billing.plans(A,'JO'))[1].amount_minor,4990);
  const request=await billing.request(A,{planId:'premium'});
  assert.equal(request.paymentMode,'manual_review');
  assert.equal((await billing.current(A)).entitlements.plan_id,'free');
  await assert.rejects(()=>admin.subscription(A,{requestId:request.id,decision:'approved',paymentReference:'pay-1',receivedAmountMinor:4990,currency:'JOD'}));
  await assert.rejects(()=>admin.subscription(ADMIN,{requestId:request.id,decision:'approved',paymentReference:'pay-1',receivedAmountMinor:10,currency:'JOD'}),e=>e.status===409);
  await admin.subscription(ADMIN,{requestId:request.id,decision:'approved',paymentReference:'pay-1',receivedAmountMinor:4990,currency:'JOD'});
  assert.equal((await billing.current(A)).entitlements.plan_id,'premium');
  assert.equal((await discovery.boost(A)).user_id,A);
  await assert.rejects(()=>discovery.boost(A),e=>e.status===409);
  assert.equal((await admin.dashboard(ADMIN)).paying_users,1);
});
test('verification requires admin and report suspension removes profile',async()=>{
  const req=await trust.request(C);
  assert.equal((await trust.verification(C)).verified,false);
  await admin.verify(ADMIN,{requestId:req.id,decision:'approved'});
  assert.equal((await trust.verification(C)).verified,true);
  const r=await trust.report(A,{targetId:C,reason:'fake_profile'});
  await admin.report(ADMIN,{reportId:r.id,decision:'suspend'});
  assert.equal((await profiles.get(C)).profile.visible,false);
});

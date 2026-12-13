const {test, before, after} = require('node:test');
const assert = require('node:assert/strict');
const {testDatabase}=require('./db.cjs');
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
let database,db,profiles,discovery,chat,trust,billing,admin,conversationId;
before(async()=>{
  database=await testDatabase();db=database.db;
  for(const id of [A,B,C,ADMIN])await db.execute(sql`insert into auth_users(id) values(${id})`);
  await db.execute(sql`insert into admins values(${ADMIN})`);
  const ctx={db,active:async id=>{const rows=await db.execute(sql`select id from profiles where id=${id} and visible and suspended_at is null`); if(!rows.length)throw new Error('inactive');},admin:async id=>{const rows=await db.execute(sql`select user_id from admins where user_id=${id}`);if(!rows.length)throw new Error('not admin');}};
  profiles=new ProfileController(ctx);discovery=new DiscoveryController(ctx);chat=new ChatController(ctx);trust=new TrustController(ctx);billing=new SubscriptionController(ctx);admin=new AdminController(ctx);
});
after(async()=>{await database?.drop();});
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
  // Extended matrimonial answers are optional and never appear in discovery results.
  await profiles.put(A,{...base,displayName:'Ahmad',gender:'male',heightCm:179,weightKg:77,
    profession:'Engineer',nationality:'JO',educationLevel:'bachelor',
    marriageType:'traditional',acceptsPolygamy:'no',religion:'',visible:true});
  const own=await profiles.get(A);
  assert.equal(own.profile.height_cm,179);
  assert.equal(own.profile.education_level,'bachelor');
  const discoveryRows=await discovery.recommend(A,10);
  assert.equal(discoveryRows[0].religion,undefined);
  assert.equal(discoveryRows[0].accepts_polygamy,undefined);
  await assert.rejects(()=>profiles.put(A,{...base,displayName:'Ahmad',gender:'male',heightCm:99}));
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
test('photo sharing is opt-in and a block revokes chat access',async()=>{
  assert.equal((await profiles.photoVisibility(A,{visibility:'matches'})).photo_visibility,'matches');
  assert.equal((await profiles.photoVisibility(A,{visibility:'matches'})).photo_visibility,'matches','repeating it is not an error');
  await trust.block(B,{targetId:A});
  await trust.block(B,{targetId:A});
  await assert.rejects(()=>chat.history(A,conversationId,{}),e=>e.status===404);
  assert.equal((await chat.conversations(B)).length,0);
});
test('results keep the API types clients rely on',async()=>{
  const {profile,preferences}=await profiles.get(A);
  assert.equal(profile.visible,true);
  assert.equal(profile.display_name,'Ahmad');
  assert.deepEqual(profile.interests,['Travel']);
  assert.deepEqual(preferences.countries,['JO']);
  assert.ok(profile.created_at instanceof Date);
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

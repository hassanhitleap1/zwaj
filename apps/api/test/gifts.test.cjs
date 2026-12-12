// Chat gifts (purchased coins only, 10% fee, hold), earnings, payout methods and staff-paid withdrawals.
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {randomUUID}=require('node:crypto');
const {PGlite}=require('@electric-sql/pglite');
const {drizzle}=require('drizzle-orm/pglite');
const {sql}=require('drizzle-orm');
const {GiftsController,EarningsController,AdminGiftsController,normalizePayoutAccount,normalizeJordanMobile,giftFee}=require('../dist/gifts');
const {CoinsController,grantCoins}=require('../dist/coins');
const {DiscoveryController}=require('../dist/discovery');
const {ChatController}=require('../dist/chat');

const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const MAN=id(1),WOMAN=id(2),OTHER=id(3),ADMIN=id(9);
let pg,db,gifts,earnings,admin,coins,discovery,chat,conversationId;
const adapt=d=>({execute:async q=>(await d.execute(q)).rows,transaction:fn=>d.transaction(tx=>fn(adapt(tx)))});
const status=e=>e?.status??e?.getStatus?.();
const buyCoins=(u,n)=>db.transaction(tx=>grantCoins(tx,u,n,'purchase',randomUUID(),'test pack'));
const settings={enabled:true,feePercent:10,holdDays:7,minWithdrawalMinor:10000,verifiedOnly:true};

before(async()=>{
  pg=new PGlite();
  await pg.exec(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;grant usage on schema auth to authenticated;`);
  for(const f of ['202612120001_core.sql','202612120004_notifications_performance.sql','202612120006_coins_payments.sql','202612120007_daily_habits.sql','202612120008_gifts_withdrawals.sql'])
    await pg.exec(readFileSync('../../supabase/migrations/'+f,'utf8'));
  db=adapt(drizzle(pg));
  for(const u of [MAN,WOMAN,OTHER,ADMIN])await db.execute(sql`insert into auth.users values(${u}::uuid)`);
  await db.execute(sql`insert into public.profiles(id,display_name,birth_date,gender,country,city) values
    (${MAN}::uuid,'Khaled','1993-01-01','male','JO','Amman'),(${WOMAN}::uuid,'Rania','1995-01-01','female','JO','Amman'),
    (${OTHER}::uuid,'Noor','1996-01-01','female','JO','Zarqa'),(${ADMIN}::uuid,'Staff','1990-01-01','male','JO','Amman')`);
  await db.execute(sql`insert into public.admins values(${ADMIN}::uuid)`);
  const ctx={db,
    active:async u=>{if(!(await db.execute(sql`select 1 from profiles where id=${u}::uuid and visible and suspended_at is null`)).length)throw Object.assign(new Error('inactive'),{status:403});},
    admin:async u=>{if(!(await db.execute(sql`select 1 from admins where user_id=${u}::uuid`)).length)throw Object.assign(new Error('not admin'),{status:403});}};
  gifts=new GiftsController(ctx);earnings=new EarningsController(ctx);admin=new AdminGiftsController(ctx);coins=new CoinsController(ctx);discovery=new DiscoveryController(ctx);chat=new ChatController(ctx);
  await discovery.like(MAN,{targetId:WOMAN});
  conversationId=(await discovery.like(WOMAN,{targetId:MAN})).conversationId;
});
after(async()=>pg?.close());

test('payout account formats and fee rounding',()=>{
  assert.equal(normalizeJordanMobile('0791234567'),'962791234567');
  assert.equal(normalizeJordanMobile('+962 77 123 4567'),'962771234567');
  assert.equal(normalizeJordanMobile('0761234567'),null);
  assert.equal(normalizePayoutAccount('cliq','rania95'),'RANIA95');
  assert.equal(normalizePayoutAccount('zaincash','0781234567'),'962781234567');
  assert.throws(()=>normalizePayoutAccount('orange_money','RANIA95'));
  assert.equal(giftFee(5000,10),500);assert.equal(giftFee(10000,10),1000);assert.equal(giftFee(5000,7.5),380);
});

test('gifts are off until admin turns them on, and only admins can',async()=>{
  assert.equal((await gifts.catalog(MAN)).enabled,false);
  await assert.rejects(()=>gifts.send(MAN,{conversationId,giftType:'gift_5',requestId:randomUUID()}),e=>status(e)===403);
  await assert.rejects(()=>admin.saveSettings(MAN,settings),e=>status(e)===403);
  await admin.saveSettings(ADMIN,settings);
  const c=await gifts.catalog(MAN);
  assert.equal(c.enabled,true);assert.deepEqual(c.gifts.map(g=>g.id),['gift_5','gift_10']);
});

test('gifts need card-bought coins; free coins never become cash',async()=>{
  await db.transaction(tx=>grantCoins(tx,MAN,1000,'checkin','2026-01-01'));
  await assert.rejects(()=>gifts.send(MAN,{conversationId,giftType:'gift_5',requestId:randomUUID()}),e=>status(e)===402);
  await buyCoins(MAN,200);
  // Ordinary spending uses free coins first, so the 200 purchased coins stay available for gifts.
  await coins.boost(MAN,{requestId:randomUUID()});
  const w=await coins.wallet(MAN);
  assert.equal(w.balance,1175);assert.equal(w.purchasedBalance,200);
});

test('sending a gift: coins out, 90% held for the receiver, a chat message, and retry-safe',async()=>{
  const requestId=randomUUID();
  const r=await gifts.send(MAN,{conversationId,giftType:'gift_5',requestId});
  assert.deepEqual([r.gift.value_minor,r.gift.fee_minor,r.gift.net_minor,r.gift.coin_cost],[5000,500,4500,170]);
  assert.equal((await gifts.send(MAN,{conversationId,giftType:'gift_5',requestId})).replayed,true);
  const w=await coins.wallet(MAN);
  assert.equal(w.purchasedBalance,30);assert.equal(w.balance,1005);
  const history=await chat.history(WOMAN,conversationId,{limit:10});
  assert.equal(history[0].gift_id,r.gift.id);assert.match(history[0].content,/5 JOD gift/);
  const e=await earnings.summary(WOMAN);
  assert.equal(e.availableMinor,0);assert.equal(e.heldMinor,4500,'held for 7 days');
  await assert.rejects(()=>gifts.send(OTHER,{conversationId,giftType:'gift_5',requestId:randomUUID()}),e=>status(e)===404,'only conversation members');
  await assert.rejects(()=>gifts.send(MAN,{conversationId,giftType:'gift_10',requestId:randomUUID()}),e=>status(e)===402);
});

test('withdrawals: verified only, payout method required, minimum, one pending, staff pay or reject',async()=>{
  const pay={amountMinor:10000,method:'cliq',requestId:randomUUID()};
  await assert.rejects(()=>earnings.withdraw(WOMAN,pay),e=>status(e)===403,'not verified');
  assert.equal((await earnings.summary(WOMAN)).reason,'verification_required');
  await db.execute(sql`update public.profiles set verified_at=now() where id=${WOMAN}::uuid`);
  // Release held gifts and add more so there is enough to withdraw.
  await buyCoins(MAN,340);
  await gifts.send(MAN,{conversationId,giftType:'gift_10',requestId:randomUUID()});
  await pg.exec(`alter table public.earnings_ledger disable trigger earnings_ledger_no_update;
    update public.earnings_ledger set available_at=now()-interval '1 minute';
    alter table public.earnings_ledger enable trigger earnings_ledger_no_update;`);
  assert.equal((await earnings.summary(WOMAN)).availableMinor,13500);
  await assert.rejects(()=>earnings.withdraw(WOMAN,pay),e=>status(e)===400,'no payout method yet');
  await earnings.saveMethod(WOMAN,'cliq',{account:'rania95',holderName:'Rania Ahmad'});
  await assert.rejects(()=>earnings.withdraw(WOMAN,{...pay,amountMinor:5000}),e=>status(e)===400,'below minimum');
  await assert.rejects(()=>earnings.withdraw(WOMAN,{...pay,amountMinor:20000}),e=>status(e)===400,'more than available');
  const w=await earnings.withdraw(WOMAN,pay);
  assert.equal(w.account,'RANIA95');assert.equal((await earnings.withdraw(WOMAN,pay)).id,w.id,'same request is not doubled');
  await assert.rejects(()=>earnings.withdraw(WOMAN,{...pay,amountMinor:10000,requestId:randomUUID()}),e=>status(e)===409);
  assert.equal((await earnings.summary(WOMAN)).availableMinor,3500);
  // Editing the payout method later doesn't redirect the pending payout.
  await earnings.saveMethod(WOMAN,'cliq',{account:'OTHER1',holderName:'Someone Else'});
  const o=await admin.overview(ADMIN);
  const row=o.withdrawals.find(x=>x.id===w.id);
  assert.equal(row.account,'RANIA95');assert.equal(row.distinct_senders,1);
  await assert.rejects(()=>admin.markPaid(WOMAN,w.id,{payoutReference:'CLIQ-123456'}),e=>status(e)===403);
  await admin.markPaid(ADMIN,w.id,{payoutReference:'CLIQ-123456'});
  await assert.rejects(()=>admin.markPaid(ADMIN,w.id,{payoutReference:'CLIQ-999999'}),e=>status(e)===404,'already paid');
  assert.equal((await earnings.summary(WOMAN)).withdrawals[0].status,'paid');

  // A second request, rejected by staff, returns the money.
  await buyCoins(MAN,340);await gifts.send(MAN,{conversationId,giftType:'gift_10',requestId:randomUUID()});
  await pg.exec(`alter table public.earnings_ledger disable trigger earnings_ledger_no_update;update public.earnings_ledger set available_at=now()-interval '1 minute';alter table public.earnings_ledger enable trigger earnings_ledger_no_update;`);
  const w2=await earnings.withdraw(WOMAN,{amountMinor:12500,method:'cliq',requestId:randomUUID()});
  await admin.reject(ADMIN,w2.id,{reason:'Name does not match the verified ID'});
  assert.equal((await earnings.summary(WOMAN)).availableMinor,12500);
  await assert.rejects(()=>db.execute(sql`delete from public.earnings_ledger where user_id=${WOMAN}::uuid`),'append-only');
});

test('an open report freezes withdrawals until staff review it',async()=>{
  await db.execute(sql`insert into public.reports(reporter_id,subject_id,reason) values(${MAN}::uuid,${WOMAN}::uuid,'spam')`);
  await assert.rejects(()=>earnings.withdraw(WOMAN,{amountMinor:10000,method:'cliq',requestId:randomUUID()}),e=>status(e)===403);
  assert.equal((await earnings.summary(WOMAN)).reason,'under_review');
});

test('admin cannot price a gift below what its coins cost',async()=>{
  const base={nameAr:'هدية',nameEn:'Gift',emoji:'🎁',valueMinor:5000,sortOrder:1,active:true};
  await assert.rejects(()=>admin.saveType(ADMIN,'gift_5',{...base,coinCost:100}),e=>status(e)===400);
  await admin.saveType(ADMIN,'gift_5',{...base,coinCost:170});
  const o=await admin.overview(ADMIN);
  assert.ok(o.cheapestFilsPerCoin>29&&o.cheapestFilsPerCoin<30.1);
  assert.equal(o.stats.fees_30d,2500);
});

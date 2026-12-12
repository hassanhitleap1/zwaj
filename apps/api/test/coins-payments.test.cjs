// Coins wallet, spending, admin provider settings, and Stripe/HyperPay fulfilment with a fake provider.
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {createHmac,randomUUID,randomBytes}=require('node:crypto');
const {PGlite}=require('@electric-sql/pglite');
const {drizzle}=require('drizzle-orm/pglite');
const {sql}=require('drizzle-orm');
process.env.PAYMENT_CONFIG_KEY=randomBytes(32).toString('base64');
process.env.PUBLIC_API_URL='https://api.zwaj.test';
const {CoinsController}=require('../dist/coins');
const {DiscoveryController}=require('../dist/discovery');
const {PaymentsController}=require('../dist/payments');
const {AdminPaymentsController}=require('../dist/admin-payments');
const {PaymentGateway,hyperpayAmount,minorFromDecimal,verifyStripeSignature}=require('../dist/payment-gateway');

const A='00000000-0000-4000-8000-0000000000a1',B='00000000-0000-4000-8000-0000000000b2',C='00000000-0000-4000-8000-0000000000c3',ADMIN='00000000-0000-4000-8000-0000000000ad';
const HYPERPAY_ENTITY='8a8294174b7ecb28014b9699220015ca';
let pg,db,coins,discovery,payments,adminPay,gateway,calls=[],responder=()=>({status:500,body:{}});
const adapt=d=>({execute:async q=>(await d.execute(q)).rows,transaction:fn=>d.transaction(tx=>fn(adapt(tx)))});
const status=e=>e?.status??e?.getStatus?.();
const balance=async id=>(await coins.wallet(id)).balance;

before(async()=>{
  pg=new PGlite();
  await pg.exec(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;grant usage on schema auth to authenticated;`);
  for(const f of ['202612120001_core.sql','202612120004_notifications_performance.sql','202612120006_coins_payments.sql','202612120007_daily_habits.sql','202612120008_gifts_withdrawals.sql'])await pg.exec(readFileSync('../../supabase/migrations/'+f,'utf8'));
  db=adapt(drizzle(pg));
  await db.execute(sql`insert into auth.users values(${A}::uuid),(${B}::uuid),(${C}::uuid),(${ADMIN}::uuid)`);
  await db.execute(sql`insert into public.profiles(id,display_name,birth_date,gender,country,city) values
    (${A}::uuid,'Ahmad','1995-01-01','male','JO','Amman'),(${B}::uuid,'Sara','1996-01-01','female','JO','Amman'),
    (${C}::uuid,'Leen','1997-01-01','female','JO','Irbid'),(${ADMIN}::uuid,'Staff','1990-01-01','male','JO','Amman')`);
  await db.execute(sql`insert into public.admins values(${ADMIN}::uuid)`);
  const ctx={db,
    active:async id=>{if(!(await db.execute(sql`select 1 from profiles where id=${id}::uuid and visible and suspended_at is null`)).length)throw Object.assign(new Error('inactive'),{status:403});},
    admin:async id=>{if(!(await db.execute(sql`select 1 from admins where user_id=${id}::uuid`)).length)throw Object.assign(new Error('not admin'),{status:403});}};
  gateway=new PaymentGateway();
  gateway.fetch=async(url,init)=>{calls.push({url:String(url),init});const r=responder(String(url),init);return new Response(JSON.stringify(r.body),{status:r.status});};
  coins=new CoinsController(ctx);discovery=new DiscoveryController(ctx);payments=new PaymentsController(ctx,gateway);adminPay=new AdminPaymentsController(ctx);
});
after(async()=>pg?.close());

test('amount helpers and Stripe signature checks',()=>{
  assert.equal(hyperpayAmount(1990,3),'1.99');
  assert.equal(hyperpayAmount(3900,2),'39.00');
  assert.throws(()=>hyperpayAmount(1995,3));
  assert.equal(minorFromDecimal('1.99',3),1990);
  assert.equal(minorFromDecimal('39.00',2),3900);
  const body=Buffer.from('{"a":1}'),t=1_700_000_000,secret='whsec_test_secret_value';
  const sig=createHmac('sha256',secret).update(`${t}.`).update(body).digest('hex');
  assert.equal(verifyStripeSignature(body,`t=${t},v1=${sig}`,secret,t),true);
  assert.equal(verifyStripeSignature(body,`t=${t},v1=${sig}`,secret,t+301),false,'outside tolerance');
  assert.equal(verifyStripeSignature(Buffer.from('{"a":2}'),`t=${t},v1=${sig}`,secret,t),false,'tampered body');
  assert.equal(verifyStripeSignature(body,undefined,secret,t),false);
});

test('spending needs enough coins and a retried request is never charged twice',async()=>{
  assert.equal(await balance(A),0);
  await assert.rejects(()=>coins.priorityLike(A,{targetId:B,requestId:randomUUID(),note:'Salam'}),e=>status(e)===402);
  await assert.rejects(()=>adminPay.adjust(A,{userId:A,delta:50,detail:'self grant',requestId:randomUUID()}),e=>status(e)===403);
  const grant=randomUUID();
  assert.equal((await adminPay.adjust(ADMIN,{userId:A,delta:50,detail:'Launch gift',requestId:grant})).applied,true);
  assert.equal((await adminPay.adjust(ADMIN,{userId:A,delta:50,detail:'Launch gift',requestId:grant})).applied,false,'same request twice');
  assert.equal(await balance(A),50);
  const req=randomUUID();
  const r=await coins.priorityLike(A,{targetId:B,requestId:req,note:'Salam, I liked your goals'});
  assert.equal(r.coinsSpent,10);assert.equal(r.matched,false);
  assert.equal(await balance(A),40);
  await assert.rejects(()=>coins.priorityLike(A,{targetId:C,requestId:req}),e=>status(e)===409);
  assert.equal(await balance(A),40);
  await assert.rejects(()=>coins.priorityLike(A,{targetId:B,requestId:randomUUID()}),e=>status(e)===409,'already priority');
  await assert.rejects(()=>adminPay.adjust(ADMIN,{userId:A,delta:-41,detail:'too much',requestId:randomUUID()}),e=>status(e)===400);
  // The ledger cannot be edited after the fact.
  await assert.rejects(()=>db.execute(sql`update public.coin_ledger set delta=1000 where user_id=${A}::uuid`));
});

test('priority likes show first with their note once likes are revealed',async()=>{
  await discovery.like(C,{targetId:A});
  const locked=await discovery.received(B);
  assert.equal(locked.locked,true);assert.equal(locked.priorityCount,1);assert.deepEqual(locked.people,[]);
  await adminPay.adjust(ADMIN,{userId:B,delta:15,detail:'test',requestId:randomUUID()});
  const r=await coins.revealLikes(B,{requestId:randomUUID()});
  assert.ok(new Date(r.endsAt)>new Date());
  const open=await discovery.received(B);
  assert.equal(open.locked,false);
  assert.equal(open.people[0].id,A);assert.equal(open.people[0].priority,true);assert.equal(open.people[0].note,'Salam, I liked your goals');
  assert.equal(await balance(B),0);
});

test('extra likes past the daily limit cost coins only when asked',async()=>{
  await db.execute(sql`update public.plans set daily_likes=1 where id='free'`);
  await db.execute(sql`delete from public.likes where sender_id=${A}::uuid`);
  await discovery.like(A,{targetId:C});
  await assert.rejects(()=>discovery.like(A,{targetId:B}),e=>status(e)===403);
  const before=await balance(A);
  const r=await discovery.like(A,{targetId:B,useCoins:true,requestId:randomUUID()});
  assert.equal(r.coinsSpent,2);assert.equal(await balance(A),before-2);
  assert.equal(r.matched,false);
  await db.execute(sql`update public.plans set daily_likes=10 where id='free'`);
});

test('boost with coins',async()=>{
  const r=await coins.boost(A,{requestId:randomUUID()});
  assert.equal(r.coinsSpent,25);
  await assert.rejects(()=>coins.boost(A,{requestId:randomUUID()}),e=>status(e)===409);
});

test('admin provider settings never return secrets and reject unsafe changes',async()=>{
  await assert.rejects(()=>adminPay.overview(A),e=>status(e)===403);
  await assert.rejects(()=>adminPay.saveProvider(ADMIN,'stripe',{enabled:true,mode:'test',publicConfig:{}}),e=>status(e)===400,'enable without key');
  await assert.rejects(()=>adminPay.saveProvider(ADMIN,'stripe',{enabled:true,mode:'test',publicConfig:{},secretKey:'sk_live_abcdefghijklmnop1234'}),e=>status(e)===400,'live key in test mode');
  await adminPay.saveProvider(ADMIN,'stripe',{enabled:true,mode:'test',publicConfig:{},secretKey:'sk_test_abcdefghijklmnopWXYZ',webhookSecret:'whsec_abcdefghijklmnop9876'});
  await assert.rejects(()=>adminPay.saveProvider(ADMIN,'stripe',{enabled:true,mode:'live',publicConfig:{}}),e=>status(e)===400,'mode switch keeps a test key');
  await assert.rejects(()=>adminPay.saveProvider(ADMIN,'hyperpay',{enabled:true,mode:'test',publicConfig:{entityId:'not-hex'},secretKey:'OGE4Mjk0MTc0YjdlY2IyODAxNGI5Njk5MjIwMDE1Y2N8c3k2S0pzVDg='}),e=>status(e)===400);
  await adminPay.saveProvider(ADMIN,'hyperpay',{enabled:true,mode:'test',publicConfig:{entityId:HYPERPAY_ENTITY,brands:['VISA','MASTER']},secretKey:'OGE4Mjk0MTc0YjdlY2IyODAxNGI5Njk5MjIwMDE1Y2N8c3k2S0pzVDg='});
  await adminPay.saveSettings(ADMIN,{mobilePurchasesEnabled:false,webReturnUrl:'https://app.zwaj.test/coins'});
  const o=await adminPay.overview(ADMIN);
  const text=JSON.stringify(o);
  assert.ok(!text.includes('abcdefghijklmnop')&&!text.includes('ciphertext')&&!text.includes('OGE4'),'no secret material in admin response');
  const stripe=o.providers.find(p=>p.id==='stripe');
  assert.equal(stripe.has_secret,true);assert.equal(stripe.secret_hint,'…WXYZ');assert.equal(stripe.webhook_secret_hint,'…9876');
  const [row]=await db.execute(sql`select secret_ciphertext from public.payment_providers where id='stripe'`);
  assert.ok(row.secret_ciphertext.startsWith('v1:')&&!row.secret_ciphertext.includes('sk_test'),'stored encrypted');
  const store=await coins.store(A);
  assert.deepEqual(store.providers.map(p=>p.id),['hyperpay','stripe']);
  assert.equal(store.packs.length,3);assert.equal(store.packs[0].currency,'JOD');
});

function stripeEvent(type,session){
  const body=Buffer.from(JSON.stringify({type,data:{object:session}}));
  const t=Math.floor(Date.now()/1000);
  const sig=createHmac('sha256','whsec_abcdefghijklmnop9876').update(`${t}.`).update(body).digest('hex');
  return {rawBody:body,headers:{'stripe-signature':`t=${t},v1=${sig}`}};
}

test('Stripe coin purchase is credited once, only from a signed webhook with matching amount',async()=>{
  await assert.rejects(()=>payments.checkout(C,{kind:'coins',packId:'starter',provider:'stripe',platform:'android'}),e=>status(e)===403,'mobile purchases off');
  responder=(url)=>url.includes('/checkout/sessions')?{status:200,body:{id:'cs_test_1',url:'https://checkout.stripe.com/c/pay/cs_test_1'}}:{status:404,body:{}};
  const c=await payments.checkout(C,{kind:'coins',packId:'starter',provider:'stripe',platform:'web'});
  assert.equal(c.redirectUrl,'https://checkout.stripe.com/c/pay/cs_test_1');
  const sent=new URLSearchParams(calls.at(-1).init.body.toString());
  assert.equal(sent.get('line_items[0][price_data][unit_amount]'),'1990');
  assert.equal(sent.get('line_items[0][price_data][currency]'),'jod');
  assert.equal(calls.at(-1).init.headers.Authorization,'Bearer sk_test_abcdefghijklmnopWXYZ');
  const session={id:'cs_test_1',status:'complete',payment_status:'paid',amount_total:1990,currency:'jod',metadata:{payment_id:c.paymentId}};
  await assert.rejects(()=>payments.stripeWebhook({...stripeEvent('checkout.session.completed',session),headers:{'stripe-signature':'t=1,v1=00'}}),e=>status(e)===401);
  assert.equal(await balance(C),0);
  await payments.stripeWebhook(stripeEvent('checkout.session.completed',session));
  await payments.stripeWebhook(stripeEvent('checkout.session.completed',session));
  assert.equal(await balance(C),50,'replayed webhook does not double-credit');
  responder=()=>({status:200,body:session});
  assert.equal((await payments.status(C,c.paymentId)).status,'paid');
  await assert.rejects(()=>payments.status(A,c.paymentId),e=>status(e)===404,'other users cannot read it');

  responder=()=>({status:200,body:{id:'cs_test_2',url:'https://checkout.stripe.com/c/pay/cs_test_2'}});
  const c2=await payments.checkout(C,{kind:'coins',packId:'popular',provider:'stripe',platform:'web'});
  await payments.stripeWebhook(stripeEvent('checkout.session.completed',{...session,id:'cs_test_2',amount_total:10,metadata:{payment_id:c2.paymentId}}));
  assert.equal(await balance(C),50,'amount mismatch is not credited');
  const [p2]=await db.execute(sql`select status,failure_code from public.payments where id=${c2.paymentId}::uuid`);
  assert.deepEqual([p2.status,p2.failure_code],['failed','amount_mismatch']);
});

test('HyperPay checkout page and status check credit coins only on a success code',async()=>{
  responder=(url)=>url.endsWith('/v1/checkouts')?{status:200,body:{id:'8AC7A4C97E2B.uat01-vm-tx01',result:{code:'000.200.100'}}}:{status:200,body:{result:{code:'000.200.000'}}};
  const c=await payments.checkout(B,{kind:'coins',packId:'starter',provider:'hyperpay',platform:'web'});
  assert.equal(c.redirectUrl,`https://api.zwaj.test/api/v1/payments/${c.paymentId}/hyperpay`);
  const sent=new URLSearchParams(calls.at(-1).init.body.toString());
  assert.deepEqual([sent.get('amount'),sent.get('currency'),sent.get('entityId'),sent.get('paymentType')],['1.99','JOD',HYPERPAY_ENTITY,'DB']);
  const page=await payments.hyperpayPage(c.paymentId);
  assert.ok(page.includes('eu-test.oppwa.com/v1/paymentWidgets.js?checkoutId=8AC7A4C97E2B.uat01-vm-tx01'));
  assert.ok(page.includes(`https://app.zwaj.test/coins?payment=${c.paymentId}`));
  assert.equal((await payments.status(B,c.paymentId)).status,'pending');
  assert.equal(await balance(B),0);
  responder=()=>({status:200,body:{amount:'1.99',currency:'JOD',result:{code:'000.100.110'}}});
  assert.equal((await payments.status(B,c.paymentId)).status,'paid');
  assert.equal((await payments.status(B,c.paymentId)).status,'paid');
  assert.equal(await balance(B),50);
  await assert.rejects(()=>payments.hyperpayPage(c.paymentId),e=>status(e)===404,'page closes after payment');

  responder=(url)=>url.endsWith('/v1/checkouts')?{status:200,body:{id:'8AC7A4C97E2B.uat01-vm-tx02'}}:{status:200,body:{amount:'1.99',currency:'JOD',result:{code:'800.100.151'}}};
  const declined=await payments.checkout(B,{kind:'coins',packId:'starter',provider:'hyperpay',platform:'web'});
  assert.equal((await payments.status(B,declined.paymentId)).status,'failed');
  assert.equal(await balance(B),50);
});

test('membership bought with Stripe starts the plan and grants its coins',async()=>{
  responder=()=>({status:200,body:{id:'cs_test_plan',url:'https://checkout.stripe.com/c/pay/cs_test_plan'}});
  const c=await payments.checkout(A,{kind:'plan',planId:'premium',provider:'stripe',platform:'web'});
  const before=await balance(A);
  await payments.stripeWebhook(stripeEvent('checkout.session.completed',{id:'cs_test_plan',status:'complete',payment_status:'paid',amount_total:4990,currency:'jod',metadata:{payment_id:c.paymentId}}));
  const [sub]=await db.execute(sql`select plan_id from public.subscriptions where user_id=${A}::uuid and revoked_at is null and ends_at>now()`);
  assert.equal(sub.plan_id,'premium');
  assert.equal(await balance(A),before+30);
  await assert.rejects(()=>payments.checkout(A,{kind:'plan',planId:'gold',provider:'stripe',platform:'web'}),e=>status(e)===409,'already a member');
});

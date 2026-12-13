const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {sql}=require('drizzle-orm');
const {testDatabase}=require('./db.cjs');
process.env.SUPABASE_URL||='http://127.0.0.1:1';
process.env.SUPABASE_PUBLISHABLE_KEY||='test';
const {ChatController}=require('../dist/chat');

test('message limits follow membership and plan',async()=>{
  const database=await testDatabase();
  try{
    const {db}=database,chat=new ChatController({db,active:async()=>{}});
    const [fresh,old]=[randomUUID(),randomUUID()],conversation=randomUUID();
    for(const id of [fresh,old]){
      await db.execute(sql`insert into auth_users(id) values(${id})`);
      await db.execute(sql`insert into profiles(id,display_name,birth_date,gender,country,city) values(${id},'Member','1990-01-01','male','JO','Amman')`);
    }
    await db.execute(sql`update profiles set created_at=now(3)-interval 8 day where id=${old}`);
    const [a,b]=[fresh,old].sort();
    await db.execute(sql`insert into conversations(id,member_a,member_b) values(${conversation},${a},${b})`);
    const send=(user,id=randomUUID())=>chat.send(user,conversation,{content:'مرحبا',clientMessageId:id});
    let last;
    for(let i=0;i<5;i++){last=randomUUID();await send(fresh,last);}
    await assert.rejects(send(fresh),/message limit/);
    await send(fresh,last); // retrying the fifth message is not a sixth one
    for(let i=0;i<6;i++) await send(old);
    // Older free members are held to the daily allowance of their plan.
    await db.execute(sql`update plans set daily_messages=7 where id='free'`);
    await send(old);
    await assert.rejects(send(old),/Daily message limit/);
    // A subscription lifts both the new-member cap and, on gold, the daily one.
    const request=randomUUID();
    await db.execute(sql`insert into subscription_requests(id,user_id,plan_id,amount_minor,currency,minor_digits,status) values(${request},${fresh},'gold',1,'JOD',3,'approved')`);
    await db.execute(sql`insert into subscriptions(user_id,plan_id,request_id,ends_at) values(${fresh},'gold',${request},now(3)+interval 30 day)`);
    for(let i=0;i<8;i++) await send(fresh);
  }finally{await database.drop();}
});

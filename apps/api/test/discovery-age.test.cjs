// Age-range edge cases for the index-friendly birth-date filter in discovery.
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {testDatabase}=require('./db.cjs');
const {sql}=require('drizzle-orm');
const {DiscoveryController}=require('../dist/discovery');
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const ME=id(1);
let database,db,discovery;
before(async()=>{
  database=await testDatabase();db=database.db;
  discovery=new DiscoveryController({db,active:async()=>{}});
  // Candidates, as (id, birth date expression): turns 25 today, 24 tomorrow-ish, 32 last birthday yesterday, turns 33 today.
  for(let n=1;n<=6;n++)await db.execute(sql`insert into auth_users(id) values(${id(n)})`);
  await db.execute(sql`
    insert into profiles(id,display_name,birth_date,gender,country,city) values
      (${ME},'Me',curdate()-interval 28 year,'male','JO','Amman'),
      (${id(2)},'Turns 25 today',curdate()-interval 25 year,'female','JO','Amman'),
      (${id(3)},'Still 24',curdate()-interval 25 year+interval 1 day,'female','JO','Amman'),
      (${id(4)},'Still 32',curdate()-interval 33 year+interval 1 day,'female','JO','Amman'),
      (${id(5)},'Turns 33 today',curdate()-interval 33 year,'female','JO','Amman'),
      (${id(6)},'Same gender',curdate()-interval 28 year,'male','JO','Amman')
  `);
  await db.execute(sql`insert into preferences(user_id,min_age,max_age) values(${ME},25,32)`);
});
after(async()=>database?.drop());
test('discovery age range is inclusive on both ends and excludes same gender',async()=>{
  const names=(await discovery.recommend(ME,50)).map(r=>r.display_name).sort();
  assert.deepEqual(names,['Still 32','Turns 25 today']);
});
test('every returned age is inside the requested range',async()=>{
  for(const r of await discovery.recommend(ME,50)){
    assert.ok(r.age>=25&&r.age<=32,`${r.display_name} is ${r.age}`);
  }
});

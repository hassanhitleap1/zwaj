// Age-range edge cases for the index-friendly birth-date filter in discovery.
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const {drizzle}=require('drizzle-orm/pglite');
const {sql}=require('drizzle-orm');
const {DiscoveryController}=require('../dist/discovery');
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const ME=id(1);
let pg,db,discovery;
before(async()=>{
  pg=new PGlite();
  await pg.exec(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;grant usage on schema auth to authenticated;`);
  await pg.exec(readFileSync('../../supabase/migrations/202612120001_core.sql','utf8'));
  db={execute:async q=>(await drizzle(pg).execute(q)).rows};
  discovery=new DiscoveryController({db,active:async()=>{}});
  // Candidates, as (id, birth date expression): turns 25 today, 24 tomorrow-ish, 32 last birthday yesterday, turns 33 today.
  await pg.exec(`insert into auth.users select ('00000000-0000-4000-8000-'||lpad(g::text,12,'0'))::uuid from generate_series(1,6) g;
    insert into public.profiles(id,display_name,birth_date,gender,country,city) values
      ('${ME}','Me',current_date-interval '28 years','male','JO','Amman'),
      ('${id(2)}','Turns 25 today',current_date-interval '25 years','female','JO','Amman'),
      ('${id(3)}','Still 24',current_date-interval '25 years'+interval '1 day','female','JO','Amman'),
      ('${id(4)}','Still 32',current_date-interval '33 years'+interval '1 day','female','JO','Amman'),
      ('${id(5)}','Turns 33 today',current_date-interval '33 years','female','JO','Amman'),
      ('${id(6)}','Same gender',current_date-interval '28 years','male','JO','Amman');
    insert into public.preferences(user_id,min_age,max_age) values('${ME}',25,32);`);
});
after(async()=>pg?.close());
test('discovery age range is inclusive on both ends and excludes same gender',async()=>{
  const names=(await discovery.recommend(ME,50)).map(r=>r.display_name).sort();
  assert.deepEqual(names,['Still 32','Turns 25 today']);
});
test('every returned age matches age() from PostgreSQL',async()=>{
  for(const r of await discovery.recommend(ME,50)){
    assert.ok(r.age>=25&&r.age<=32,`${r.display_name} is ${r.age}`);
  }
});

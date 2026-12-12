// Times the discovery query on a synthetic PGlite dataset. Usage: npm run build && node bench/discovery.bench.cjs [profiles]
const {readFileSync}=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const {drizzle}=require('drizzle-orm/pglite');
const {sql}=require('drizzle-orm');
const {DiscoveryController}=require('../dist/discovery');
const N=Number(process.argv[2]||20000);
(async()=>{
  const pg=new PGlite();
  await pg.exec(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;grant usage on schema auth to authenticated;`);
  await pg.exec(readFileSync(__dirname+'/../../../supabase/migrations/202612120001_core.sql','utf8'));
  await pg.exec(`insert into auth.users select ('00000000-0000-4000-8000-'||lpad(g::text,12,'0'))::uuid from generate_series(1,${N}) g;
    insert into public.profiles(id,display_name,birth_date,gender,country,city,interests)
    select ('00000000-0000-4000-8000-'||lpad(g::text,12,'0'))::uuid,'User '||g,
      current_date-interval '18 years'-(g%15000)*interval '1 day',
      case when g%2=0 then 'male' else 'female' end,(array['JO','SA','AE'])[1+g%3],(array['Amman','Riyadh','Dubai','Irbid'])[1+g%4],
      array['reading','travel','sport'] from generate_series(1,${N}) g;
    insert into public.preferences(user_id,min_age,max_age,countries) values('00000000-0000-4000-8000-000000000001',25,32,'{JO}');
    analyze;`);
  const db={execute:async q=>(await drizzle(pg).execute(q)).rows};
  const c=new DiscoveryController({db,active:async()=>{}});
  const me='00000000-0000-4000-8000-000000000001';
  await c.recommend(me,20);
  const runs=20,t=performance.now();
  for(let i=0;i<runs;i++)await c.recommend(me,20);
  console.log(JSON.stringify({profiles:N,avgMs:+((performance.now()-t)/runs).toFixed(1),results:(await c.recommend(me,20)).length}));
  await pg.close();
})();

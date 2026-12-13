// Times the discovery query on a synthetic MySQL dataset. Usage: npm run build && node bench/discovery.bench.cjs [profiles]
const {sql}=require('drizzle-orm');
const {testDatabase}=require('../test/db.cjs');
const {DiscoveryController}=require('../dist/discovery');
const N=Number(process.argv[2]||20000);
(async()=>{
  const database=await testDatabase();
  const {db}=database;
  try{
    const uid=sql`concat('00000000-0000-4000-8000-',lpad(seq,12,'0'))`;
    const series=sql.raw('seq_1_to_'+N); // MariaDB sequence engine
    await db.execute(sql`insert into auth_users(id) select ${uid} from ${series}`);
    await db.execute(sql`insert into profiles(id,display_name,birth_date,gender,country,city,interests)
      select ${uid},concat('User ',seq),curdate()-interval 18 year-interval (seq%15000) day,
        if(seq%2=0,'male','female'),elt(1+seq%3,'JO','SA','AE'),elt(1+seq%4,'Amman','Riyadh','Dubai','Irbid'),
        '["reading","travel","sport"]' from ${series}`);
    const me='00000000-0000-4000-8000-000000000001';
    await db.execute(sql`insert into preferences(user_id,min_age,max_age,countries) values(${me},25,32,'["JO"]')`);
    const c=new DiscoveryController({db,active:async()=>{}});
    await c.recommend(me,20);
    const runs=20,t=performance.now();
    for(let i=0;i<runs;i++)await c.recommend(me,20);
    console.log(JSON.stringify({profiles:N,avgMs:+((performance.now()-t)/runs).toFixed(1),results:(await c.recommend(me,20)).length}));
  }finally{await database.drop();}
})();

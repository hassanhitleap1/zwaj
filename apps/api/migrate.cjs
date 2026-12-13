'use strict';
// Applies database/mysql/migrations/*.sql once each, in name order. Usage: npm run migrate
require('dotenv/config');
const {readdirSync,readFileSync}=require('node:fs');
const path=require('node:path');
const mysql=require('mysql2/promise');
const DIR=path.join(__dirname,'../../database/mysql/migrations');

async function migrate(url,log=()=>{}){
 const target=new URL(url);
 const name=decodeURIComponent(target.pathname.slice(1));
 if(!/^[A-Za-z0-9_]+$/.test(name))throw Error('DATABASE_URL must name a database, e.g. mysql://root@127.0.0.1:3306/sakan');
 target.pathname='/';
 const connection=await mysql.createConnection({uri:target.toString(),multipleStatements:true,charset:'utf8mb4'});
 try{
  await connection.query("set time_zone='+00:00', sql_mode='STRICT_ALL_TABLES,NO_ENGINE_SUBSTITUTION'");
  await connection.query(`create database if not exists \`${name}\` character set utf8mb4 collate utf8mb4_unicode_ci`);
  await connection.query(`use \`${name}\``);
  await connection.query('create table if not exists schema_migrations(name varchar(190) primary key, applied_at datetime(3) not null default current_timestamp(3))');
  const [done]=await connection.query('select name from schema_migrations');
  const applied=new Set(done.map(row=>row.name));
  for(const file of readdirSync(DIR).filter(f=>f.endsWith('.sql')).sort()){
   if(applied.has(file))continue;
   // DDL is not transactional in MySQL: a failed file must be fixed on an empty database.
   await connection.query(readFileSync(path.join(DIR,file),'utf8'));
   await connection.query('insert into schema_migrations(name) values(?)',[file]);
   log('applied '+file);
  }
 }finally{await connection.end();}
}
module.exports={migrate};
if(require.main===module){
 const url=process.env.DATABASE_URL;
 if(!url){console.error('Missing DATABASE_URL');process.exit(1);}
 migrate(url,console.log).then(()=>console.log('Database is up to date'))
  .catch(error=>{console.error('Migration failed:',error.message);process.exitCode=1;});
}

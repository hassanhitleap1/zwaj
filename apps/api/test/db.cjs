// A throwaway, fully migrated MySQL database per test file. Needs a running server (XAMPP).
const {randomBytes}=require('node:crypto');
const mysql=require('mysql2/promise');
const {migrate}=require('../migrate.cjs');
const {createDatabase}=require('../dist/database');
const SERVER=process.env.TEST_DATABASE_URL||'mysql://root@127.0.0.1:3306/';

async function testDatabase(){
  const name='sakan_test_'+randomBytes(6).toString('hex');
  const url=new URL(SERVER);url.pathname='/'+name;
  await migrate(url.toString());
  const {db,close}=createDatabase(url.toString());
  return {db,async drop(){
    await close();
    const connection=await mysql.createConnection({uri:SERVER});
    try{await connection.query('drop database `'+name+'`');}finally{await connection.end();}
  }};
}
module.exports={testDatabase};

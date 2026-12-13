const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {sql}=require('drizzle-orm');
const {testDatabase}=require('./db.cjs');
process.env.SUPABASE_URL||='http://127.0.0.1:1';
process.env.SUPABASE_PUBLISHABLE_KEY||='test';
const {AdminUsersController}=require('../dist/admin-users');

test('only staff can list and activate accounts',async()=>{
  const database=await testDatabase();
  try{
    const {db}=database;
    const [staff,member]=[randomUUID(),randomUUID()];
    for(const id of [staff,member]) await db.execute(sql`insert into auth_users(id) values(${id})`);
    await db.execute(sql`insert into admins(user_id) values(${staff})`);
    const activated=[];
    const users=new AdminUsersController({db,admin:async id=>{const rows=await db.execute(sql`select user_id from admins where user_id=${id}`);if(!rows.length)throw new Error('Administrator required');}});
    users.accounts=()=>({
      listUsers:async()=>({data:{users:[{id:member,email:'new@example.com',created_at:'2026-01-02T00:00:00Z'},{id:staff,email:'staff@example.com',email_confirmed_at:'2026-01-01T00:00:00Z',created_at:'2026-01-01T00:00:00Z'}]},error:null}),
      updateUserById:async(id,body)=>{activated.push([id,body]);return {error:null};},
    });
    await assert.rejects(users.list(member),/Administrator required/);
    await assert.rejects(users.activate(member,member),/Administrator required/);
    const list=await users.list(staff);
    assert.deepEqual(list.users.map(u=>[u.email,u.confirmed,u.isAdmin,u.profile]),[['new@example.com',false,false,null],['staff@example.com',true,true,null]]);
    await users.activate(staff,member);
    assert.deepEqual(activated,[[member,{email_confirm:true}]]);
    const [log]=await db.execute(sql`select action,target_id from audit_logs where actor_id=${staff}`);
    assert.equal(log.action,'user:activate');
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    await assert.rejects(new AdminUsersController({db,admin:async()=>{}}).list(staff),/SERVICE_ROLE_KEY/);
  }finally{await database.drop();}
});

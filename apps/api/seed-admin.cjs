'use strict';
// Creates (or resets) a staff account in Supabase Auth and grants it admin rights in MySQL.
// Usage: npm run seed:admin            (ADMIN_PHONE and ADMIN_PASSWORD from .env)
//        npm run seed:admin -- 07XXXXXXXX "password"
require('dotenv/config');
const {execSync}=require('node:child_process');
const {createClient}=require('@supabase/supabase-js');
const mysql=require('mysql2/promise');

const need=(value,name)=>{if(!value)throw Error('Missing '+name);return value;};
/** Staff sign in with a phone number; Supabase stores it as this address (see apps/admin/app.vue). */
const loginEmail=login=>/^\d{9,15}$/.test(login)?login+'@phone.sakan.app':login;

/** SUPABASE_SERVICE_ROLE_KEY if set, otherwise read it through the logged-in Supabase CLI. Never printed. */
function serviceKey(url){
 if(process.env.SUPABASE_SERVICE_ROLE_KEY)return process.env.SUPABASE_SERVICE_ROLE_KEY;
 const ref=new URL(url).hostname.split('.')[0];
 if(!/^[a-z0-9]+$/.test(ref))throw Error('Set SUPABASE_SERVICE_ROLE_KEY for this server');
 const out=execSync(`supabase projects api-keys --project-ref ${ref} --output-format json`,{encoding:'utf8',stdio:['ignore','pipe','ignore']});
 const data=JSON.parse(out.slice(out.search(/[[{]/)));
 const key=(Array.isArray(data)?data:data.keys??[]).find(k=>k.name==='service_role')?.api_key;
 return need(key,'service_role key from the Supabase CLI');
}

async function main(){
 const url=need(process.env.SUPABASE_URL,'SUPABASE_URL');
 const email=loginEmail(need(process.argv[2]??process.env.ADMIN_PHONE,'ADMIN_PHONE').trim());
 const password=need(process.argv[3]??process.env.ADMIN_PASSWORD,'ADMIN_PASSWORD');
 const auth=createClient(url,serviceKey(url),{auth:{persistSession:false,autoRefreshToken:false}}).auth.admin;

 let user;
 for(let page=1;!user;page++){
  const {data,error}=await auth.listUsers({page,perPage:200});
  if(error)throw error;
  user=data.users.find(u=>u.email===email.toLowerCase());
  if(data.users.length<200)break;
 }
 const {data,error}=user
  ?await auth.updateUserById(user.id,{password,email_confirm:true})
  :await auth.createUser({email,password,email_confirm:true});
 if(error)throw error;

 const db=await mysql.createConnection({uri:need(process.env.DATABASE_URL,'DATABASE_URL')});
 try{
  await db.query('insert into auth_users(id) values(?) on duplicate key update id=id',[data.user.id]);
  await db.query('insert into admins(user_id) values(?) on duplicate key update user_id=user_id',[data.user.id]);
 }finally{await db.end();}
 console.log(`Admin ready: ${email.split('@')[0]} (${data.user.id})`);
}
main().catch(error=>{console.error('Seeding failed:',error.message);process.exitCode=1;});

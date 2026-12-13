const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {sql}=require('drizzle-orm');
const {testDatabase}=require('./db.cjs');
process.env.SUPABASE_URL||='http://127.0.0.1:1';
process.env.SUPABASE_PUBLISHABLE_KEY||='test';
const {PhotosController,cleanJpeg}=require('../dist/photos');

const segment=(marker,body)=>Buffer.concat([Buffer.from([0xff,marker,(body.length+2)>>8,(body.length+2)&255]),Buffer.from(body)]);
const jpeg=Buffer.concat([Buffer.from([0xff,0xd8]),segment(0xe1,'Exif-GPS'),segment(0xfe,'comment'),segment(0xdb,'table'),
  segment(0xda,'scan'),Buffer.from([1,0xff,0x00,2,0xff,0xd0,3,0xff,0xd9]),Buffer.from('trailing secret')]);

test('metadata and trailing data are removed from uploads',()=>{
  const clean=cleanJpeg(jpeg);
  assert.ok(clean);
  for(const hidden of ['Exif-GPS','comment','trailing']) assert.equal(clean.includes(hidden),false);
  assert.ok(clean.includes('table'));
  assert.deepEqual([...clean.subarray(-2)],[0xff,0xd9]);
  assert.equal(cleanJpeg(Buffer.from('<svg onload=alert(1)>')),null);
  assert.equal(cleanJpeg(jpeg.subarray(0,12)),null);
});

test('a photo is served only to a mutual match the owner opted into',async()=>{
  const database=await testDatabase();
  try{
    const {db}=database,photos=new PhotosController({db});
    const [owner,peer,stranger]=[randomUUID(),randomUUID(),randomUUID()];
    for(const id of [owner,peer,stranger]){
      await db.execute(sql`insert into auth_users(id) values(${id})`);
      await db.execute(sql`insert into profiles(id,display_name,birth_date,gender,country,city) values(${id},'Member','1990-01-01','male','JO','Amman')`);
    }
    const [a,b]=[owner,peer].sort();
    await db.execute(sql`insert into conversations(id,member_a,member_b) values(${randomUUID()},${a},${b})`);
    await photos.upload(owner,{data:jpeg.toString('base64')});
    assert.match((await photos.mine(owner)).photo,/^data:image\/jpeg;base64,/);
    assert.equal((await photos.matched(peer,owner)).photo,null,'private by default');
    await db.execute(sql`update profiles set photo_visibility='matches' where id=${owner}`);
    assert.ok((await photos.matched(peer,owner)).photo);
    assert.equal((await photos.matched(stranger,owner)).photo,null);
    await db.execute(sql`insert into blocks(blocker_id,blocked_id) values(${owner},${peer})`);
    assert.equal((await photos.matched(peer,owner)).photo,null,'a block revokes it');
    await photos.remove(owner);
    assert.equal((await photos.mine(owner)).photo,null);
  }finally{await database.drop();}
});

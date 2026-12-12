const {test}=require('node:test');
const assert=require('node:assert/strict');
const {generateKeyPairSync}=require('node:crypto');
const {quietHours,enabledForKind,backoffMs,localizedCopy,makeAssertion}=require('../notification-worker-helpers.cjs');
test('quiet hours support ranges across midnight and timezone conversion',()=>{
 assert.equal(quietHours(new Date('2026-12-12T22:45:00Z'),'Asia/Amman','23:00','07:00'),true);
 assert.equal(quietHours(new Date('2026-12-12T12:00:00Z'),'Asia/Amman','23:00','07:00'),false);
 assert.equal(quietHours(new Date('2026-12-12T12:00:00Z'),'Asia/Amman',null,null),false);
 assert.equal(quietHours(new Date('2026-12-12T12:00:00Z'),'Asia/Amman','09:00','17:00'),true);
});
test('notification preferences fail closed for unknown events and marketing',()=>{
 assert.equal(enabledForKind(null,'message'),true);
 assert.equal(enabledForKind({messages:false},'message'),false);
 assert.equal(enabledForKind({marketing:true},'marketing'),false);
 assert.equal(enabledForKind({},'unknown'),false);
 assert.equal(localizedCopy('message').en,'New message');
 assert.equal(localizedCopy('unknown'),null);
 assert.equal(enabledForKind({reminders:false},'reminder'),false);
 assert.equal(enabledForKind({},'reminder'),true);
 assert.equal(localizedCopy('reminder').en,'A conversation is waiting for you');
});
test('retry delays are bounded and non-negative',()=>{
 for(let attempt=1;attempt<12;attempt++){
  const value=backoffMs(attempt);
  assert.ok(value>0 && value<=901000);
 }
});
test('service account OAuth assertion has short expiry and correct scope',()=>{
 const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048,privateKeyEncoding:{type:'pkcs8',format:'pem'},
 publicKeyEncoding:{type:'spki',format:'pem'}});
 const jwt=makeAssertion({private_key:privateKey,client_email:'worker@example.test'},1000);
 const fields=jwt.split('.');
 assert.equal(fields.length,3);
 const payload=JSON.parse(Buffer.from(fields[1],'base64url').toString());
 assert.equal(payload.iat,1000);
 assert.equal(payload.exp,4000);
 assert.match(payload.scope,/firebase.messaging/);
});

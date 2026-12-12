'use strict';
const {createSign}=require('node:crypto');
const {readFileSync}=require('node:fs');
function quietHours(now,timeZone,start,end){
 if(!start||!end||start===end)return false;
 const hhmm=new Intl.DateTimeFormat('en-GB',{timeZone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now);
 const current=Number(hhmm.slice(0,2))*60+Number(hhmm.slice(3,5));
 const asMin=s=>Number(s.slice(0,2))*60+Number(s.slice(3,5));
 const a=asMin(start),b=asMin(end);
 return a<b?current>=a&&current<b:current>=a||current<b;
}
function enabledForKind(p,kind){
 const field={message:'messages',match:'matches',like:'likes',verification:'verification',subscription:'subscriptions',reminder:'reminders',gift:'messages',payout:'subscriptions'}[kind];
 if(!field)return false; // Never push unknown or marketing kinds by default.
 return p?.[field]!==false;
}
function backoffMs(attempt){
 return Math.min(15*60_000,Math.min(2**Math.min(attempt,10)*5_000,15*60_000)+Math.floor(Math.random()*1_000));
}
function localizedCopy(kind){
 const names={message:['رسالة جديدة','New message'],match:['توافق جديد','New mutual match'],
 like:['اهتمام جديد','New interest'],verification:['تحديث حالة التوثيق','Verification update'],
 subscription:['تحديث الاشتراك','Membership update'],
 reminder:['محادثة بانتظارك','A conversation is waiting for you'],
 gift:['وصلتك هدية','You received a gift'],
 payout:['تحديث طلب السحب','Withdrawal update']};
 const pair=names[kind];return pair?{ar:pair[0],en:pair[1]}:null;
}
function makeAssertion(credential,now=Math.floor(Date.now()/1000)){
 const header={alg:'RS256',typ:'JWT'};
 const claims={iss:credential.client_email,scope:'https://www.googleapis.com/auth/firebase.messaging',
 aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3000};
 const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
 const message=b64(header)+'.'+b64(claims);
 const signer=createSign('RSA-SHA256');signer.update(message);signer.end();
 return message+'.'+signer.sign(credential.private_key,'base64url');
}
function loadCredentials(path){
 if(!path)throw Error('GOOGLE_APPLICATION_CREDENTIALS path is required');
 const parsed=JSON.parse(readFileSync(path,'utf8'));
 if(parsed.type!=='service_account'||!parsed.client_email||!parsed.private_key||!parsed.project_id)
  throw Error('A valid Firebase service-account credential is required');
 return parsed;
}
module.exports={quietHours,enabledForKind,backoffMs,localizedCopy,makeAssertion,loadCredentials};

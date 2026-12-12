<script setup lang="ts">
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
const cfg = useRuntimeConfig().public;
const ar = ref(true);
const t = (a:string,e:string)=>ar.value?a:e;
let client:SupabaseClient|undefined;
const signedIn=ref(false),email=ref(''),password=ref(''),busy=ref(false),error=ref(''),success=ref('');
const metrics=ref<Record<string,any>>({});
const reviews=ref<Record<string,any[]>>({verifications:[],subscriptions:[],reports:[]});
const proof=reactive<Record<string,string>>({});
const approval=reactive<Record<string,boolean>>({});
const cards = [
  ['profiles','الملفات الشخصية','Profiles'],
  ['visible_profiles','الحسابات الظاهرة','Visible profiles'],
  ['paying_users','المشتركون المدفوعون','Paying users'],
  ['messages_24h','رسائل آخر 24 ساعة','Messages in 24h'],
  ['open_reports','البلاغات المفتوحة','Open reports'],
  ['pending_verifications','طلبات التوثيق','Verification requests'],
  ['pending_subscriptions','طلبات الاشتراك','Subscription requests']
];
onMounted(async()=>{
  if(!cfg.apiUrl||!cfg.supabaseUrl||!cfg.supabasePublishableKey){error.value='Configure public API and Supabase settings.';return;}
  client=createClient(cfg.supabaseUrl,cfg.supabasePublishableKey);
  const {data}=await client.auth.getSession();
  if(data.session){signedIn.value=true;await load();}
});
async function api(path:string,body?:Record<string,unknown>){
  const {data}=await client!.auth.getSession();
  if(!data.session)throw new Error('Sign in again.');
  return await $fetch<any>(cfg.apiUrl+'/api/v1/admin'+path,{
    method:body?'POST':'GET',body,headers:{Authorization:'Bearer '+data.session.accessToken}
  });
}
const err=(e:any)=>String(e?.data?.message??e?.message??e);
async function load(){
  error.value='';
  try{[metrics.value,reviews.value]=await Promise.all([api('/dashboard'),api('/reviews')]);}
  catch(e){metrics.value={};reviews.value={verifications:[],subscriptions:[],reports:[]};error.value=err(e);}
}
async function login(){
  if(!client)return;
  busy.value=true;error.value='';
  try{const {error:e}=await client.auth.signInWithPassword({email:email.value,password:password.value});if(e)throw e;password.value='';signedIn.value=true;await load();}
  catch(e){error.value=err(e);}finally{busy.value=false;}
}
async function logout(){
  await client?.auth.signOut();signedIn.value=false;metrics.value={};reviews.value={verifications:[],subscriptions:[],reports:[]};error.value='';success.value='';
}
function money(row:any,key='amount_minor'){return (Number(row[key])/10**Number(row.minor_digits)).toFixed(row.minor_digits)+' '+row.currency;}
async function action(path:string,body:Record<string,unknown>,confirmText:string){
  if(!window.confirm(confirmText))return;
  busy.value=true;error.value='';success.value='';
  try{await api(path,body);success.value=t('تم تسجيل المراجعة','Review saved');await load();}
  catch(e){error.value=err(e);}finally{busy.value=false;}
}
</script>
<template>
  <div :dir="ar?'rtl':'ltr'" class="shell">
    <header><div class="brand"><span class="mark">♡</span><div><strong>زواج | Zwaj</strong><small>{{ t('لوحة إدارة المنصة','Operations dashboard') }}</small></div></div><div class="actions"><button class="ghost" @click="ar=!ar">{{ar?'English':'العربية'}}</button><button v-if="signedIn" class="ghost" @click="logout">{{t('خروج','Sign out')}}</button></div></header>
    <main v-if="!signedIn" class="signin">
      <section class="hero"><span class="eyebrow">{{t('إدارة موثوقة','Trusted operations')}}</span><h1>{{t('الثقة أولاً.','Trust comes first.')}}</h1><p>{{t('مراجعة الطلبات والبلاغات ومتابعة الأداء من مكان واحد.','Review requests, safeguard members and monitor real performance in one place.')}}</p></section>
      <form class="card form" @submit.prevent="login"><h2>{{t('تسجيل دخول الموظفين','Staff sign in')}}</h2><label>{{t('البريد الإلكتروني','Email')}}<input v-model="email" type="email" required autocomplete="username"/></label><label>{{t('كلمة المرور','Password')}}<input v-model="password" type="password" required autocomplete="current-password"/></label><button :disabled="busy">{{t('دخول','Sign in')}}</button><p v-if="error" class="error" role="alert">{{error}}</p><small>{{t('الدخول للحسابات المصرّح لها إدارياً فقط.','Only explicitly authorized admin accounts can access these tools.')}}</small></form>
    </main>
    <main v-else>
      <div class="heading"><div><span class="eyebrow">{{t('البيانات الفعلية','Live operational data')}}</span><h1>{{t('نظرة عامة','Overview')}}</h1></div><button class="ghost" :disabled="busy" @click="load">{{t('تحديث','Refresh')}}</button></div>
      <p v-if="error" class="error" role="alert">{{error}}</p><p v-if="success" class="success" role="status">{{success}}</p>
      <section class="metrics"><div v-for="item in cards" :key="item[0]" class="card"><small>{{t(item[1]!,item[2]!)}}</small><strong>{{metrics[item[0]!]??'—'}}</strong></div></section>
      <section class="card"><h2>{{t('المدفوعات المعتمدة هذا الشهر','Approved payments this month')}}</h2><p class="subtle">{{t('حسب العملة، من المدفوعات التي راجعها الموظفون. ليست أرباحاً صافية.','Grouped by currency, from manually verified payments; not net profit.')}}</p><div v-if="!metrics.revenue?.length" class="subtle">{{t('لا توجد بيانات','No data')}}</div><div v-for="r in metrics.revenue??[]" :key="r.currency" class="money">{{money(r,'approved_amount_minor')}}</div></section>
      <section class="card"><h2>{{t('طلبات التوثيق','Verification reviews')}}</h2><p class="subtle">{{t('لا تعتمد أي حساب قبل التحقق المستقل من الهوية والعمر.','Approve only after independently checking the user’s identity and age.')}}</p><p v-if="!reviews.verifications?.length" class="subtle">{{t('لا توجد طلبات','No pending requests')}}</p>
        <article v-for="r in reviews.verifications" :key="r.id" class="review"><div><strong>{{r.display_name}}</strong><small>{{r.user_id}} · {{r.created_at}}</small></div><label class="check"><input v-model="approval[r.id]" type="checkbox"/>{{t('تم التحقق المستقل من الهوية والعمر','Identity and age independently verified')}}</label><div class="actions"><button :disabled="busy||!approval[r.id]" @click="action('/verification/review',{requestId:r.id,decision:'approved'},t('اعتماد التوثيق؟','Approve verification?'))">{{t('اعتماد','Approve')}}</button><button class="ghost" :disabled="busy" @click="action('/verification/review',{requestId:r.id,decision:'rejected'},t('رفض الطلب؟','Reject request?'))">{{t('رفض','Reject')}}</button></div></article>
      </section>
      <section class="card"><h2>{{t('طلبات الاشتراك','Subscription requests')}}</h2><p class="subtle">{{t('الدفع الخارجي يحتاج مراجعة حقيقية. لا يتم خصم الأموال من هذه الصفحة.','External payments require real verification; this page does not charge customers.')}}</p><p v-if="!reviews.subscriptions?.length" class="subtle">{{t('لا توجد طلبات','No pending requests')}}</p>
        <article v-for="r in reviews.subscriptions" :key="r.id" class="review"><div><strong>{{r.plan_id}} · {{money(r)}}</strong><small>{{r.user_id}}</small></div><label>{{t('مرجع الدفع المؤكد','Verified payment reference')}}<input v-model="proof[r.id]" :placeholder="t('المرجع من مزود الدفع','Provider reference')"/></label><label class="check"><input v-model="approval[r.id]" type="checkbox"/>{{t('المبلغ والعملة مطابقان لسجل الدفع الخارجي','Amount and currency matched against external payment record')}}</label><div class="actions"><button :disabled="busy||!approval[r.id]||!proof[r.id]||proof[r.id]!.length<4" @click="action('/subscription/review',{requestId:r.id,decision:'approved',paymentReference:proof[r.id],receivedAmountMinor:r.amount_minor,currency:r.currency},t('تأكيد اعتماد الاشتراك؟','Activate verified subscription?'))">{{t('اعتماد','Approve')}}</button><button class="ghost" :disabled="busy" @click="action('/subscription/review',{requestId:r.id,decision:'rejected'},t('رفض الطلب؟','Reject request?'))">{{t('رفض','Reject')}}</button></div></article>
      </section>
      <section class="card"><h2>{{t('البلاغات','Reports')}}</h2><p v-if="!reviews.reports?.length" class="subtle">{{t('لا توجد بلاغات','No open reports')}}</p><article v-for="r in reviews.reports" :key="r.id" class="review"><strong>{{r.reason}}</strong><p>{{r.details||'—'}}</p><small>{{r.subject_id}}</small><div class="actions"><button class="ghost" :disabled="busy" @click="action('/report/review',{reportId:r.id,decision:'resolved'},t('إغلاق البلاغ؟','Resolve report?'))">{{t('حل','Resolve')}}</button><button class="ghost" :disabled="busy" @click="action('/report/review',{reportId:r.id,decision:'dismissed'},t('رفض البلاغ؟','Dismiss report?'))">{{t('رفض','Dismiss')}}</button><button class="danger" :disabled="busy" @click="action('/report/review',{reportId:r.id,decision:'suspend'},t('هل راجعت الأدلة وتريد إيقاف الحساب؟','Have you reviewed the evidence and confirmed the suspension?'))">{{t('إيقاف الحساب','Suspend account')}}</button></div></article></section>
    </main><footer>Zwaj · {{t('خصوصية، جدية، ثقة','Privacy, intention, trust')}}</footer>
  </div>
</template>
<style>
:root{font-family:system-ui,-apple-system,Arial,sans-serif;color:#173e35;background:#f7f4ee;font-synthesis:none}*{box-sizing:border-box}body{margin:0}button,input{font:inherit}header{display:flex;justify-content:space-between;align-items:center;padding:20px max(24px,calc((100vw - 1200px)/2));border-bottom:1px solid #e1ddcf;background:#fff} .brand{display:flex;gap:12px;align-items:center}.mark{background:#17483e;color:#f0cd8c;border-radius:15px;padding:8px 14px;font-size:25px}.brand strong{font-size:19px}.brand small,.review small{display:block;color:#6c7f78;overflow-wrap:anywhere}.actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center}main{max-width:1200px;margin:auto;padding:35px 24px}.signin{display:grid;grid-template-columns:1.2fr 1fr;align-items:center;gap:30px;min-height:70vh}.hero{background:#17483e;color:#fff;border-radius:26px;padding:48px}.hero h1{font-size:clamp(36px,6vw,68px);line-height:1.1;margin:16px 0}.hero p{line-height:1.8;color:#e0ece3}.eyebrow{color:#a48145;font-size:12px;font-weight:700;letter-spacing:.04em}.card{background:#fff;border:1px solid #e8e4da;border-radius:18px;padding:20px;margin-bottom:16px}.form{display:grid;gap:16px}.heading{display:flex;justify-content:space-between;align-items:center}h1{margin:8px 0 24px;font-size:36px}h2{font-size:21px;margin:0 0 10px}.metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(165px,1fr));gap:12px}.metrics strong{display:block;font-size:30px;margin-top:12px}.metrics small,.subtle{color:#6c7f78}.money{font-size:20px;font-weight:700;margin:6px 0}.review{border-top:1px solid #e2e7dc;padding:16px 0;display:grid;gap:9px}.check{display:flex;align-items:center;gap:8px}.check input{width:auto;margin:0}label{display:grid;gap:6px;font-size:14px}input{width:100%;padding:12px 14px;border:1px solid #d5ded4;border-radius:10px;background:#fbfaf7;color:#173e35}button{border:0;background:#17483e;color:white;padding:11px 18px;border-radius:10px;font-weight:600;cursor:pointer}button:disabled{opacity:.45;cursor:not-allowed}.ghost{background:#edf1e9;color:#17483e}.danger{background:#9b362e}.error,.success{padding:14px;border-radius:10px;background:#fbe5e0;color:#8e3027;overflow-wrap:anywhere}.success{background:#deeedf;color:#17483e}footer{text-align:center;color:#6c7f78;padding:20px;font-size:13px}@media(max-width:700px){.signin{grid-template-columns:1fr}.hero{padding:30px}header{padding:15px}.metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.heading h1{font-size:28px}}
</style>

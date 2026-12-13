<script setup lang="ts">
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
const cfg = useRuntimeConfig().public;
const ar = ref(true);
const currentView = ref<'overview'|'verifications'|'subscriptions'|'reports'|'payments'|'engagement'|'gifts'|'users'>('overview');
const search = ref('');
const reportReason = ref('all');
const refreshing = ref(false);
const lastUpdated = ref<Date|null>(null);
const sections = [
  {id:'overview',ar:'نظرة عامة',en:'Overview',icon:'◫'},
  {id:'users',ar:'المستخدمون',en:'Users',icon:'☺'},
  {id:'verifications',ar:'طلبات التوثيق',en:'Verification',icon:'✓'},
  {id:'subscriptions',ar:'الاشتراكات',en:'Subscriptions',icon:'◇'},
  {id:'reports',ar:'السلامة والبلاغات',en:'Safety & Reports',icon:'⚑'},
  {id:'payments',ar:'المدفوعات والعملات',en:'Payments & coins',icon:'◎'},
  {id:'engagement',ar:'المكافآت والتذكيرات',en:'Rewards & reminders',icon:'☼'},
  {id:'gifts',ar:'الهدايا والسحوبات',en:'Gifts & withdrawals',icon:'❀'}
] as const;
const filtered = (type:'verifications'|'subscriptions'|'reports') => (reviews.value[type] ?? []).filter((item:any)=>{
  const q=search.value.trim().toLowerCase();
  if(type==='reports' && reportReason.value!=='all' && item.reason!==reportReason.value) return false;
  return !q || [item.id,item.display_name,item.user_id,item.subject_id,item.reason,item.details,item.plan_id].some(v=>String(v??'').toLowerCase().includes(q));
});
const count = (id:string) => id==='reports' ? (metrics.value.open_reports??0) : id==='verifications' ? (metrics.value.pending_verifications??0) : id==='subscriptions' ? (metrics.value.pending_subscriptions??0) : 0;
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
async function api(path:string,body?:Record<string,unknown>,method?:'GET'|'POST'|'PUT'){
  const {data}=await client!.auth.getSession();
  if(!data.session)throw new Error('Sign in again.');
  return await $fetch<any>(cfg.apiUrl+'/api/v1/admin'+path,{
    method:method??(body?'POST':'GET'),body,headers:{Authorization:'Bearer '+data.session.access_token}
  });
}
const err=(e:any)=>String(e?.data?.message??e?.message??e);
async function load(){
  if(refreshing.value)return;
  refreshing.value=true;error.value='';
  try{[metrics.value,reviews.value]=await Promise.all([api('/dashboard'),api('/reviews')]);lastUpdated.value=new Date();}
  catch(e){error.value=err(e);}
  finally{refreshing.value=false;}
}
// Staff may sign in with a phone number; it is stored as this address (see apps/api/seed-admin.cjs).
const loginEmail=(value:string)=>{const v=value.trim();return /^\d{9,15}$/.test(v)?v+'@phone.sakan.app':v;};
async function login(){
  if(!client)return;
  busy.value=true;error.value='';
  try{const {error:e}=await client.auth.signInWithPassword({email:loginEmail(email.value),password:password.value});if(e)throw e;password.value='';signedIn.value=true;await load();}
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
    <header><div class="brand"><span class="mark">♡</span><div><strong>سَكَن <span class="english-name">SAKAN</span></strong><small>{{ t('لوحة إدارة المنصة','Operations dashboard') }}</small></div></div><div class="actions"><button class="ghost" @click="ar=!ar">{{ar?'English':'العربية'}}</button><button v-if="signedIn" class="ghost" @click="logout">{{t('خروج','Sign out')}}</button></div></header>
    <main v-if="!signedIn" class="signin">
      <section class="hero"><span class="eyebrow">{{t('إدارة موثوقة','Trusted operations')}}</span><h1>{{t('الثقة أولاً.','Trust comes first.')}}</h1><p>{{t('مراجعة الطلبات والبلاغات ومتابعة الأداء من مكان واحد.','Review requests, safeguard members and monitor real performance in one place.')}}</p></section>
      <form class="card form" @submit.prevent="login"><h2>{{t('تسجيل دخول الموظفين','Staff sign in')}}</h2><label>{{t('رقم الهاتف أو البريد الإلكتروني','Phone or email')}}<input v-model="email" type="text" dir="ltr" required autocomplete="username"/></label><label>{{t('كلمة المرور','Password')}}<input v-model="password" type="password" required autocomplete="current-password"/></label><button :disabled="busy">{{t('دخول','Sign in')}}</button><p v-if="error" class="error" role="alert">{{error}}</p><small>{{t('الدخول للحسابات المصرّح لها إدارياً فقط.','Only explicitly authorized admin accounts can access these tools.')}}</small></form>
    </main>
    <main v-else class="admin-main">
      <nav class="workspace-nav" :aria-label="t('أقسام لوحة الإدارة','Admin sections')">
        <button v-for="section in sections" :key="section.id" type="button" class="workspace-tab" :class="{selected:currentView===section.id}" :aria-current="currentView===section.id?'page':undefined" @click="currentView=section.id;search='';reportReason='all'">
          <span class="tab-symbol" aria-hidden="true">{{section.icon}}</span>{{t(section.ar,section.en)}}<span v-if="['verifications','subscriptions','reports'].includes(section.id)" class="count-pill">{{count(section.id)}}</span>
        </button>
      </nav>
      <div class="heading"><div><span class="eyebrow">{{t('إدارة سَكَن بأمان','SAKAN CONTROL CENTER')}}</span><h1>{{t(sections.find(s=>s.id===currentView)?.ar||'نظرة عامة',sections.find(s=>s.id===currentView)?.en||'Overview')}}</h1><p class="heading-subtitle">{{t('عمليات موثوقة وقرارات واضحة من مكان واحد','Trust, clarity and operations in one place')}}</p></div><div class="refresh-actions"><small v-if="lastUpdated">{{t('آخر تحديث','Updated')}} {{new Date(lastUpdated).toLocaleTimeString(ar?'ar-JO':'en-US')}}</small><button class="ghost" :disabled="busy||refreshing" @click="load">{{refreshing?t('يتم التحديث','Refreshing…'):t('↻ تحديث البيانات','↻ Refresh')}}</button></div></div>
      <p v-if="error" class="error" role="alert">{{error}}</p><p v-if="success" class="success" role="status">{{success}}</p>
      <section v-if="currentView==='overview'" class="metrics"><div v-for="item in cards" :key="item[0]" class="card"><small>{{t(item[1]!,item[2]!)}}</small><strong>{{metrics[item[0]!]??'—'}}</strong></div></section>
      <section v-if="currentView==='overview'" class="card"><h2>{{t('المدفوعات المعتمدة هذا الشهر','Approved payments this month')}}</h2><p class="subtle">{{t('حسب العملة، من المدفوعات التي راجعها الموظفون. ليست أرباحاً صافية.','Grouped by currency, from manually verified payments; not net profit.')}}</p><div v-if="!metrics.revenue?.length" class="subtle">{{t('لا توجد بيانات','No data')}}</div><div v-for="r in metrics.revenue??[]" :key="r.currency" class="money">{{money(r,'approved_amount_minor')}}</div></section>
      <PaymentsPanel v-if="currentView==='payments'" :ar="ar" :api-url="cfg.apiUrl" :call="api" />
      <EngagementPanel v-if="currentView==='engagement'" :ar="ar" :call="api" />
      <UsersPanel v-if="currentView==='users'" :ar="ar" :call="api" />
      <GiftsPanel v-if="currentView==='gifts'" :ar="ar" :call="api" />
      <div v-if="['verifications','subscriptions','reports'].includes(currentView)" class="filter-bar"><label>{{t('ابحث في الطلبات','Search records')}}<input v-model="search" type="search" :placeholder="t('الاسم، المعرّف، السبب...','Name, ID, reason...')" /></label><label v-if="currentView==='reports'">{{t('نوع البلاغ','Report type')}}<select v-model="reportReason"><option value="all">{{t('جميع الأنواع','All reasons')}}</option><option value="harassment">{{t('إساءة','Harassment')}}</option><option value="fake_profile">{{t('حساب وهمي','Fake account')}}</option><option value="spam">{{t('رسائل مزعجة','Spam')}}</option><option value="underage">{{t('قاصر','Underage')}}</option><option value="other">{{t('أخرى','Other')}}</option></select></label><span class="filter-count">{{t('النتائج','Results')}}: {{filtered(currentView as 'verifications'|'subscriptions'|'reports').length}}</span></div>
      <section v-if="currentView==='verifications'" class="card"><h2>{{t('طلبات التوثيق','Verification reviews')}}</h2><p class="subtle">{{t('لا تعتمد أي حساب قبل التحقق المستقل من الهوية والعمر.','Approve only after independently checking the user’s identity and age.')}}</p><p v-if="!reviews.verifications?.length" class="subtle">{{t('لا توجد طلبات','No pending requests')}}</p>
        <article v-for="r in filtered('verifications')" :key="r.id" class="review"><div><strong>{{r.display_name}}</strong><small>{{r.user_id}} · {{r.created_at}}</small></div><label class="check"><input v-model="approval[r.id]" type="checkbox"/>{{t('تم التحقق المستقل من الهوية والعمر','Identity and age independently verified')}}</label><div class="actions"><button :disabled="busy||!approval[r.id]" @click="action('/verification/review',{requestId:r.id,decision:'approved'},t('اعتماد التوثيق؟','Approve verification?'))">{{t('اعتماد','Approve')}}</button><button class="ghost" :disabled="busy" @click="action('/verification/review',{requestId:r.id,decision:'rejected'},t('رفض الطلب؟','Reject request?'))">{{t('رفض','Reject')}}</button></div></article>
      </section>
      <section v-if="currentView==='subscriptions'" class="card"><h2>{{t('طلبات الاشتراك','Subscription requests')}}</h2><p class="subtle">{{t('الدفع الخارجي يحتاج مراجعة حقيقية. لا يتم خصم الأموال من هذه الصفحة.','External payments require real verification; this page does not charge customers.')}}</p><p v-if="!reviews.subscriptions?.length" class="subtle">{{t('لا توجد طلبات','No pending requests')}}</p>
        <article v-for="r in filtered('subscriptions')" :key="r.id" class="review"><div><strong>{{r.plan_id}} · {{money(r)}}</strong><small>{{r.user_id}}</small></div><label>{{t('مرجع الدفع المؤكد','Verified payment reference')}}<input v-model="proof[r.id]" :placeholder="t('المرجع من مزود الدفع','Provider reference')"/></label><label class="check"><input v-model="approval[r.id]" type="checkbox"/>{{t('المبلغ والعملة مطابقان لسجل الدفع الخارجي','Amount and currency matched against external payment record')}}</label><div class="actions"><button :disabled="busy||!approval[r.id]||!proof[r.id]||proof[r.id]!.length<4" @click="action('/subscription/review',{requestId:r.id,decision:'approved',paymentReference:proof[r.id],receivedAmountMinor:r.amount_minor,currency:r.currency},t('تأكيد اعتماد الاشتراك؟','Activate verified subscription?'))">{{t('اعتماد','Approve')}}</button><button class="ghost" :disabled="busy" @click="action('/subscription/review',{requestId:r.id,decision:'rejected'},t('رفض الطلب؟','Reject request?'))">{{t('رفض','Reject')}}</button></div></article>
      </section>
      <section v-if="currentView==='reports'" class="card"><h2>{{t('البلاغات','Reports')}}</h2><p v-if="!reviews.reports?.length" class="subtle">{{t('لا توجد بلاغات','No open reports')}}</p><article v-for="r in filtered('reports')" :key="r.id" class="review"><strong>{{r.reason}}</strong><p>{{r.details||'—'}}</p><small>{{r.subject_id}}</small><div class="actions"><button class="ghost" :disabled="busy" @click="action('/report/review',{reportId:r.id,decision:'resolved'},t('إغلاق البلاغ؟','Resolve report?'))">{{t('حل','Resolve')}}</button><button class="ghost" :disabled="busy" @click="action('/report/review',{reportId:r.id,decision:'dismissed'},t('رفض البلاغ؟','Dismiss report?'))">{{t('رفض','Dismiss')}}</button><button class="danger" :disabled="busy" @click="action('/report/review',{reportId:r.id,decision:'suspend'},t('هل راجعت الأدلة وتريد إيقاف الحساب؟','Have you reviewed the evidence and confirmed the suspension?'))">{{t('إيقاف الحساب','Suspend account')}}</button></div></article></section>
    </main><footer>سَكَن | SAKAN · {{t('خصوصية، جدية، ثقة','Privacy, intention, trust')}}</footer>
  </div>
</template>
<style>
@import url('https://fonts.googleapis.com/css2?family=Cairo:wght@400;500;600;700;800&family=Inter:wght@400;500;600;700;800&display=swap');
:root{--sakan-forest:#123F35;--sakan-emerald:#176B5B;--sakan-sage:#DCE9E0;--sakan-gold:#C6A66B;--sakan-ivory:#FAF8F3;--sakan-ink:#182F2C;--sakan-line:#E2E9E3;--sakan-danger:#A53C38;font-family:'Cairo','Inter',sans-serif;color:var(--sakan-ink);background:var(--sakan-ivory);font-synthesis:none}*{box-sizing:border-box}body{margin:0}button,input{font:inherit}header{display:flex;justify-content:space-between;align-items:center;padding:20px max(24px,calc((100vw - 1200px)/2));border-bottom:1px solid #e1ddcf;background:#fff} .brand{display:flex;gap:12px;align-items:center}.mark{background:#17483e;color:#f0cd8c;border-radius:15px;padding:8px 14px;font-size:25px}.brand strong{font-size:19px}.brand small,.review small{display:block;color:#6c7f78;overflow-wrap:anywhere}.actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center}main{max-width:1200px;margin:auto;padding:35px 24px}.signin{display:grid;grid-template-columns:1.2fr 1fr;align-items:center;gap:30px;min-height:70vh}.hero{background:#17483e;color:#fff;border-radius:26px;padding:48px}.hero h1{font-size:clamp(36px,6vw,68px);line-height:1.1;margin:16px 0}.hero p{line-height:1.8;color:#e0ece3}.eyebrow{color:#a48145;font-size:12px;font-weight:700;letter-spacing:.04em}.card{background:#fff;border:1px solid #e8e4da;border-radius:18px;padding:20px;margin-bottom:16px}.form{display:grid;gap:16px}.heading{display:flex;justify-content:space-between;align-items:center}h1{margin:8px 0 24px;font-size:36px}h2{font-size:21px;margin:0 0 10px}.metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(165px,1fr));gap:12px}.metrics strong{display:block;font-size:30px;margin-top:12px}.metrics small,.subtle{color:#6c7f78}.money{font-size:20px;font-weight:700;margin:6px 0}.review{border-top:1px solid #e2e7dc;padding:16px 0;display:grid;gap:9px}.check{display:flex;align-items:center;gap:8px}.check input{width:auto;margin:0}label{display:grid;gap:6px;font-size:14px}input{width:100%;padding:12px 14px;border:1px solid #d5ded4;border-radius:10px;background:#fbfaf7;color:#173e35}button{border:0;background:#17483e;color:white;padding:11px 18px;border-radius:10px;font-weight:600;cursor:pointer}button:disabled{opacity:.45;cursor:not-allowed}.ghost{background:#edf1e9;color:#17483e}.danger{background:#9b362e}.error,.success{padding:14px;border-radius:10px;background:#fbe5e0;color:#8e3027;overflow-wrap:anywhere}.success{background:#deeedf;color:#17483e}footer{text-align:center;color:#6c7f78;padding:20px;font-size:13px}@media(max-width:700px){.signin{grid-template-columns:1fr}.hero{padding:30px}header{padding:15px}.metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.heading h1{font-size:28px}}

/* SAKAN 2026 visual identity: accessible evergreen, sage, champagne and ivory. */
.shell{min-height:100vh;background:radial-gradient(ellipse at top right,#e9f0e9 0,transparent 35%),var(--sakan-ivory)}
header{background:#fffefb;border-bottom:1px solid var(--sakan-line);box-shadow:0 2px 16px #123f3509}
.brand{color:var(--sakan-forest)}.brand strong{font-weight:800}.brand .english-name{font-family:Inter,sans-serif;font-size:.62em;letter-spacing:.12em;margin-inline-start:5px}
.mark{background:linear-gradient(145deg,#176b5b,#123f35);color:var(--sakan-gold);box-shadow:0 6px 20px #123f3520}
.admin-main{max-width:1360px;padding-top:24px}
.workspace-nav{display:flex;flex-wrap:wrap;gap:8px;padding:10px;border:1px solid var(--sakan-line);border-radius:18px;background:#fff;margin-bottom:26px;box-shadow:0 7px 28px #123f3508}
.workspace-tab{display:flex;align-items:center;gap:9px;background:transparent;color:#56756c;padding:12px 16px;font-size:14px;border-radius:12px;transition:background .15s,color .15s}
.workspace-tab:hover{background:#f1f6f1;color:var(--sakan-forest)}.workspace-tab.selected{background:var(--sakan-forest);color:#fff}
.tab-symbol{font-size:20px;line-height:1}.count-pill{border-radius:20px;background:#e4eee5;color:var(--sakan-forest);padding:2px 8px;font:600 12px Inter,sans-serif}.workspace-tab.selected .count-pill{background:#ffffff25;color:white}
.heading{gap:14px;margin-bottom:19px;align-items:end}.heading h1{font-size:clamp(27px,3vw,36px);color:var(--sakan-forest);margin-bottom:5px}.heading-subtitle{color:#71877b;font-size:13px;margin:0}.refresh-actions{display:flex;align-items:center;gap:12px;color:#83968e;font-size:12px}
.metrics{grid-template-columns:repeat(auto-fit,minmax(185px,1fr));gap:16px;margin-bottom:20px}.metrics .card{border-radius:20px;position:relative;border:1px solid var(--sakan-line);padding:23px;background:#fff;box-shadow:0 10px 32px #123f3508}.metrics strong{color:var(--sakan-forest);font-family:Inter,'Cairo',sans-serif;font-weight:800}
.card{border-color:var(--sakan-line);box-shadow:0 8px 28px #123f3508;border-radius:20px}.card h2{color:var(--sakan-forest)}
.review{gap:13px;padding:21px 6px}.review:hover{background:#f8fbf8}.review strong{color:var(--sakan-forest)}
button:not(.workspace-tab){transition:transform .15s,box-shadow .15s;background:var(--sakan-forest)}button:not(:disabled):hover{transform:translateY(-1px);box-shadow:0 5px 12px #123f3520}
button.ghost{background:#edf4ed;color:var(--sakan-forest);border:1px solid #dce8da}button.danger{background:var(--sakan-danger)}
input,select{border:1px solid #cbd9d0;border-radius:11px;background:#fff;color:var(--sakan-ink);font-family:inherit}input:focus-visible,select:focus-visible,button:focus-visible{outline:3px solid #bbd6cc;outline-offset:2px}
.filter-bar{display:flex;align-items:end;flex-wrap:wrap;gap:16px;padding:18px 20px;border-radius:18px;border:1px solid var(--sakan-line);background:#fff;margin-bottom:16px}.filter-bar label{flex:1;min-width:180px}.filter-bar select{padding:11px;width:100%}.filter-count{font-weight:700;color:var(--sakan-emerald);font-size:13px;padding-bottom:12px}
.error{border:1px solid #f1c9c1}.success{border:1px solid #bedcc6}.signin .hero{background:linear-gradient(140deg,#123f35,#176b5b);box-shadow:0 18px 45px #123f3520}
@media(max-width:700px){.workspace-nav{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px}.workspace-tab{padding:10px;font-size:12px;justify-content:center}.refresh-actions{flex-wrap:wrap;justify-content:flex-end}.filter-bar{padding:12px}.metrics{grid-template-columns:repeat(2,minmax(0,1fr))}}
</style>

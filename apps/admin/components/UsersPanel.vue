<script setup lang="ts">
// Registered accounts (from Supabase Auth) with their member profile, and activation of unconfirmed ones.
const props = defineProps<{ ar: boolean; call: (path: string, body?: Record<string, unknown>, method?: 'GET' | 'POST' | 'PUT') => Promise<any> }>();
const t = (a: string, e: string) => props.ar ? a : e;
const data = ref<any>(null), page = ref(1), busy = ref(false), loading = ref(false), error = ref(''), success = ref('');
const search = ref(''), status = ref<'all' | 'pending' | 'active'>('all');
const err = (e: any) => {
  const message = String(e?.data?.message ?? e?.message ?? e);
  return message.includes('SERVICE_ROLE_KEY') ? t('أضف SUPABASE_SERVICE_ROLE_KEY في ملف apps/api/.env ثم أعد تشغيل الـ API.', 'Add SUPABASE_SERVICE_ROLE_KEY to apps/api/.env, then restart the API.') : message;
};
/** Phone accounts are stored as <number>@phone.sakan.app. */
const login = (email: string) => email.replace(/@phone\.sakan\.app$/, '');
const date = (v: string | null) => v ? new Date(v).toLocaleString(props.ar ? 'ar-JO-u-nu-latn' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
const shown = computed(() => (data.value?.users ?? []).filter((u: any) => {
  if (status.value !== 'all' && u.confirmed !== (status.value === 'active')) return false;
  const q = search.value.trim().toLowerCase();
  return !q || [u.email, u.profile?.name, u.profile?.city, u.id].some(v => String(v ?? '').toLowerCase().includes(q));
}));
async function load() {
  loading.value = true; error.value = '';
  try { data.value = await props.call('/users?page=' + page.value); } catch (e) { error.value = err(e); } finally { loading.value = false; }
}
onMounted(load);
function go(step: number) { page.value += step; success.value = ''; load(); }
async function activate(u: any) {
  if (!window.confirm(t(`تفعيل الحساب ${login(u.email)}؟ سيتمكن صاحبه من الدخول دون رسالة التأكيد، فتأكد أن البريد يخصه.`, `Activate ${login(u.email)}? The owner can then sign in without the confirmation email, so make sure the address is theirs.`))) return;
  busy.value = true; error.value = ''; success.value = '';
  try { await props.call(`/users/${u.id}/activate`, {}, 'POST'); u.confirmed = true; success.value = t('تم تفعيل الحساب', 'Account activated'); }
  catch (e) { error.value = err(e); }
  finally { busy.value = false; }
}
</script>
<template>
  <div class="filter-bar">
    <label>{{ t('ابحث', 'Search') }}<input v-model="search" type="search" :placeholder="t('البريد، الرقم، الاسم...', 'Email, phone, name...')"></label>
    <label>{{ t('الحالة', 'Status') }}<select v-model="status"><option value="all">{{ t('الكل', 'All') }}</option><option value="pending">{{ t('بانتظار التفعيل', 'Waiting for activation') }}</option><option value="active">{{ t('مفعّل', 'Active') }}</option></select></label>
    <button class="ghost" :disabled="loading" @click="load">{{ loading ? t('يتم التحديث', 'Refreshing…') : t('↻ تحديث', '↻ Refresh') }}</button>
  </div>
  <p v-if="error" class="error" role="alert">{{ error }}</p>
  <p v-if="success" class="success" role="status">{{ success }}</p>
  <section v-if="data" class="card">
    <h2>{{ t('المستخدمون', 'Users') }}</h2>
    <p class="subtle">{{ t('الحساب بانتظار التفعيل لم يؤكد بريده بعد ولا يستطيع الدخول. البحث ضمن الصفحة الحالية.', 'An account waiting for activation has not confirmed its email and cannot sign in. Search covers this page.') }}</p>
    <p v-if="!shown.length" class="subtle">{{ t('لا يوجد مستخدمون', 'No users') }}</p>
    <article v-for="u in shown" :key="u.id" class="review user-row">
      <div>
        <strong><bdi>{{ u.profile?.name || login(u.email) }}</bdi></strong>
        <small v-if="u.profile"><bdi dir="ltr">{{ login(u.email) }}</bdi></small>
        <small v-if="u.profile">{{ u.profile.gender === 'female' ? t('أنثى', 'Female') : t('ذكر', 'Male') }} · {{ u.profile.city }} · {{ u.profile.country }}<template v-if="u.profile.verified"> · {{ t('موثق', 'Verified') }}</template></small>
        <small v-else>{{ t('لم يعبّئ ملفه بعد', 'No profile yet') }}</small>
        <small>{{ t('التسجيل', 'Registered') }}: {{ date(u.createdAt) }} · {{ t('آخر دخول', 'Last sign-in') }}: {{ date(u.lastSignInAt) }}</small>
      </div>
      <div class="actions">
        <span class="user-state" :class="{ waiting: !u.confirmed }">{{ u.confirmed ? t('مفعّل', 'Active') : t('بانتظار التفعيل', 'Waiting') }}</span>
        <span v-if="u.isAdmin" class="user-state">{{ t('موظف', 'Staff') }}</span>
        <span v-if="u.profile?.suspended" class="user-state waiting">{{ t('موقوف', 'Suspended') }}</span>
        <button v-if="!u.confirmed" :disabled="busy" @click="activate(u)">{{ t('تفعيل', 'Activate') }}</button>
      </div>
    </article>
    <div v-if="page > 1 || data.hasMore" class="actions">
      <button class="ghost" :disabled="page === 1 || loading" @click="go(-1)">{{ t('السابق', 'Previous') }}</button>
      <span>{{ t('صفحة', 'Page') }} {{ page }}</span>
      <button class="ghost" :disabled="!data.hasMore || loading" @click="go(1)">{{ t('التالي', 'Next') }}</button>
    </div>
  </section>
</template>
<style scoped>
.user-row { grid-template-columns: minmax(0, 1fr) auto; align-items: center; }
.user-state { border-radius: 20px; padding: 4px 12px; background: #deeedf; color: #17483e; font-size: 13px; font-weight: 700; }
.user-state.waiting { background: #f8ecd2; color: #75561d; }
@media (max-width: 600px) { .user-row { grid-template-columns: 1fr; } }
</style>

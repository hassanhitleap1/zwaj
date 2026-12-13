<script setup lang="ts">
const { locale, local, tr } = useSakan();
const api = useApi();
const ui = useUi();
const { checkout } = useActions();
const me = useState<any>('me');
const label = (map: Record<string, [string, string]>, key: string) => map[key]?.[locale.value === 'ar' ? 0 : 1] || key;
const { data, error, loading, reload } = useLoad(async () => {
  const [plans, mine, store] = await Promise.all([
    api.get('/subscriptions/plans?country=' + me.value.profile.country),
    api.get('/subscriptions/me'),
    api.get('/coins/store').catch(() => ({ providers: [] })), // hidden profiles can still see plans
  ]);
  return { plans, ...mine, providers: store.providers };
});
const planName = (id: string) => { const p = data.value?.plans.find((x: any) => x.id === id); return p ? (locale.value === 'ar' ? p.name_ar : p.name_en) : id; };
const busy = ref('');
async function requestPlan(planId: string) {
  busy.value = planId;
  try {
    await api.post('/subscriptions/requests', { planId });
    ui.notify(tr('تم تسجيل الطلب؛ لم يتم الخصم.', 'Request recorded; no payment taken.'));
    await reload();
  } catch (e) { ui.fail(e); }
  busy.value = '';
}
async function cancel(requestId: string) {
  if (!await ui.ask({ title: tr('إلغاء الطلب؟', 'Cancel this request?'), confirmLabel: tr('إلغاء الطلب', 'Cancel request'), cancelLabel: tr('تراجع', 'Back'), danger: true })) return;
  try { await api.post('/subscriptions/requests/cancel', { requestId }); await reload(); } catch (e) { ui.fail(e); }
}
</script>
<template>
  <div class="stack">
    <h1>{{ tr('اختر عضويتك', 'Choose your membership') }}</h1>
    <AppState :loading="loading" :error="error" :has-data="!!data" @retry="reload">
      <p class="notice">
        <span>{{ tr('عضويتك الحالية: ', 'Current membership: ') }}<strong>{{ locale === 'ar' ? data.entitlements.name_ar : data.entitlements.name_en }}</strong>
          <span v-if="data.entitlements.ends_at"> · {{ tr('تنتهي ', 'ends ') }}{{ formatDate(data.entitlements.ends_at, locale, false) }}</span></span>
      </p>
      <p class="muted">{{ data.providers.length
        ? tr('ادفع بالبطاقة لتفعيل العضوية، أو سجّل طلباً يراجعه الفريق يدوياً.', 'Pay by card to activate, or send a request for manual review.')
        : tr('الطلبات الحالية تتم بالمراجعة اليدوية؛ لا يتم خصم أي مبلغ من الموقع.', 'Requests are reviewed manually; the site does not charge you.') }}</p>
      <p v-if="!data.plans.length" class="empty">{{ tr('لا توجد خطط في بلدك حالياً.', 'No plans are available in your country yet.') }}</p>
      <div class="plans">
        <article v-for="p in data.plans" :key="p.id" class="card plan" :class="{ current: p.id === data.entitlements.plan_id }">
          <h2>{{ locale === 'ar' ? p.name_ar : p.name_en }}</h2>
          <p class="price"><bdi dir="ltr">{{ formatMinor(p.amount_minor, p.minor_digits, p.currency) }}</bdi> <small>/ {{ tr('30 يوم', '30d') }}</small></p>
          <ul>
            <li>{{ tr(`${p.daily_likes} اهتمام يومياً`, `${p.daily_likes} interests per day`) }}</li>
            <li v-if="Number(p.reveal_likes)">{{ tr('معرفة من أبدى اهتماماً', 'See who liked you') }}</li>
            <li>{{ tr(`${p.monthly_boosts} تعزيز شهري`, `${p.monthly_boosts} monthly boosts`) }}</li>
            <li>{{ p.daily_messages ? tr(`${p.daily_messages} رسالة يومياً`, `${p.daily_messages} messages per day`) : tr('رسائل بلا حدود', 'Unlimited messages') }}</li>
            <li v-if="p.id === 'free'">{{ tr('في أول 7 أيام: 5 رسائل بكل محادثة', 'First 7 days: 5 messages per chat') }}</li>
            <li>{{ tr('خيارات الخصوصية والحظر والإبلاغ مجانية للجميع', 'Privacy, blocking and reporting are free for everyone') }}</li>
          </ul>
          <span v-if="p.id === data.entitlements.plan_id" class="tag">✓ {{ tr('خطتك الحالية', 'Your plan') }}</span>
          <div v-else-if="p.id !== 'free'" class="actions">
            <button v-if="data.providers.length" type="button" class="btn btn-sm" @click="checkout({ kind: 'plan', planId: p.id }, data.providers)">💳 {{ tr('الدفع بالبطاقة', 'Pay by card') }}</button>
            <button type="button" class="btn btn-sm" :class="{ 'btn-outline': data.providers.length }" :disabled="busy === p.id" @click="requestPlan(p.id)">{{ tr('طلب الاشتراك', 'Request membership') }}</button>
          </div>
        </article>
      </div>
      <h2>{{ tr('طلباتك', 'Your requests') }}</h2>
      <p v-if="!data.requests.length" class="muted">{{ tr('لا توجد طلبات.', 'No requests yet.') }}</p>
      <ul v-else class="list">
        <li v-for="r in data.requests" :key="r.id" class="item">
          <span class="grow"><strong>{{ planName(r.plan_id) }}</strong><span class="muted">{{ formatMinor(r.amount_minor, r.minor_digits, r.currency) }} · {{ formatDate(r.created_at, locale, false) }}</span></span>
          <span class="tag">{{ label(statusNames, r.status) }}</span>
          <button v-if="r.status === 'pending'" type="button" class="btn btn-sm btn-outline" @click="cancel(r.id)">{{ tr('إلغاء', 'Cancel') }}</button>
        </li>
      </ul>
      <p><NuxtLink class="muted underline" :to="local('app/wallet')">{{ tr('تبحث عن العملات؟ افتح المحفظة', 'Looking for coins? Open your wallet') }}</NuxtLink></p>
    </AppState>
  </div>
</template>

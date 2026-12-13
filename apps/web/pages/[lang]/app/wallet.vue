<script setup lang="ts">
const { locale, tr } = useSakan();
const api = useApi();
const ui = useUi();
const route = useRoute();
const { checkout } = useActions();
const label = (map: Record<string, [string, string]>, key: string) => map[key]?.[locale.value === 'ar' ? 0 : 1] || key;
const { data, error, loading, reload } = useLoad(async () => {
  const [wallet, store] = await Promise.all([api.get('/coins/wallet'), api.get('/coins/store').catch(() => ({ packs: [], providers: [] }))]);
  return { wallet, store };
});
const waiting = ref(String(route.query.payment || ''));
async function check() {
  try {
    const p = await api.get('/payments/' + encodeURIComponent(waiting.value));
    ui.notify(p.status === 'paid' ? tr('تم الدفع بنجاح', 'Payment successful')
      : p.status === 'pending' ? tr('الدفع قيد المعالجة', 'Payment is still processing')
      : tr('لم يكتمل الدفع', 'Payment was not completed'), p.status !== 'paid' && p.status !== 'pending');
    if (p.status !== 'pending') waiting.value = '';
    await reload();
  } catch (e) { ui.fail(e); }
}
onMounted(() => { if (waiting.value) check(); });
const reason = (h: any) => h.reason === 'spend' ? label(costNames, h.detail) : label(ledgerNames, h.reason);
</script>
<template>
  <div class="stack">
    <h1>{{ tr('محفظة العملات', 'Coins wallet') }}</h1>
    <AppState :loading="loading" :error="error" :has-data="!!data" @retry="reload">
      <div class="card center">
        <p class="big">{{ data.wallet.balance }}</p>
        <p>{{ tr('عملة', 'coins') }}</p>
        <p class="muted small">{{ tr(`منها ${data.wallet.purchasedBalance} مشتراة (تصلح للهدايا)`, `${data.wallet.purchasedBalance} purchased (usable for gifts)`) }}</p>
      </div>
      <p v-if="waiting" class="notice"><span>{{ tr('هل أنهيت الدفع؟', 'Finished paying?') }}</span><button type="button" class="btn btn-sm" @click="check">{{ tr('تحقق', 'Check') }}</button></p>
      <h2>{{ tr('شراء عملات', 'Buy coins') }}</h2>
      <p v-if="!data.store.providers.length" class="muted">{{ tr('الدفع غير متاح حالياً.', 'Payments are not available yet.') }}</p>
      <ul class="list">
        <li v-for="k in data.store.packs" :key="k.id" class="item">
          <span aria-hidden="true">🪙</span>
          <span class="grow"><strong>{{ tr(`${k.coins} عملة`, `${k.coins} coins`) }}</strong><span class="muted"><bdi dir="ltr">{{ formatMinor(k.amount_minor, k.minor_digits, k.currency) }}</bdi></span></span>
          <button v-if="data.store.providers.length" type="button" class="btn btn-sm" @click="checkout({ kind: 'coins', packId: k.id }, data.store.providers)">{{ tr('شراء', 'Buy') }}</button>
        </li>
      </ul>
      <h2>{{ tr('ماذا تشتري العملات', 'What coins buy') }}</h2>
      <ul class="list"><li v-for="c in data.wallet.costs" :key="c.action" class="item"><span class="grow">{{ label(costNames, c.action) }}</span><span class="tag">{{ tr(`${c.cost} عملة`, `${c.cost} coins`) }}</span></li></ul>
      <h2>{{ tr('السجل', 'History') }}</h2>
      <p v-if="!data.wallet.history.length" class="muted">{{ tr('لا توجد حركات بعد.', 'No activity yet.') }}</p>
      <ul v-else class="list">
        <li v-for="h in data.wallet.history" :key="h.id" class="item">
          <span class="grow"><span>{{ reason(h) }}</span><span class="muted">{{ formatDate(h.created_at, locale) }}</span></span>
          <strong dir="ltr">{{ Number(h.delta) > 0 ? '+' : '' }}{{ h.delta }}</strong>
        </li>
      </ul>
    </AppState>
  </div>
</template>

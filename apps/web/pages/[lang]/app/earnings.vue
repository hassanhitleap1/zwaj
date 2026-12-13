<script setup lang="ts">
const { locale, tr } = useSakan();
const api = useApi();
const ui = useUi();
const label = (map: Record<string, [string, string]>, key: string) => map[key]?.[locale.value === 'ar' ? 0 : 1] || key;
const { data, error, loading, reload } = useLoad(() => api.get('/earnings'));
const saved = (method: string) => data.value.payoutMethods.find((m: any) => m.method === method);
const reasons: Record<string, [string, string]> = {
  verification_required: ['السحب متاح للحسابات الموثقة فقط.', 'Withdrawals need a verified account.'],
  under_review: ['السحب متوقف مؤقتاً أثناء مراجعة بلاغ.', 'Withdrawals are paused while a report is reviewed.'],
  account_inactive: ['الحساب غير نشط.', 'Your account is not active.'],
};
const historyNames: Record<string, [string, string]> = { gift_received: ['هدية مستلمة', 'Gift received'], withdrawal: ['سحب', 'Withdrawal'], withdrawal_reversed: ['إرجاع مبلغ سحب', 'Withdrawal returned'] };

async function editMethod(method: string) {
  const current = saved(method);
  const values = await ui.ask({
    title: label(payoutNames, method), confirmLabel: tr('حفظ', 'Save'),
    fields: [
      { name: 'account', value: current?.account || '', maxlength: 40, label: method === 'cliq' ? tr('اسم كليك المستعار أو رقم الجوال', 'CliQ alias or mobile number') : tr('رقم جوال المحفظة', 'Wallet mobile number') },
      { name: 'holderName', value: current?.holder_name || '', maxlength: 80, label: tr('الاسم كما في الهوية', 'Name as on your ID') },
    ],
  });
  if (!values) return;
  try {
    await api.put('/earnings/payout-methods/' + method, { account: values.account!.trim(), holderName: values.holderName!.trim() });
    await reload();
  } catch (e) { ui.fail(e); }
}
async function removeMethod(method: string) {
  if (!await ui.ask({ title: tr('حذف طريقة الاستلام؟', 'Remove payout method?'), message: label(payoutNames, method), confirmLabel: tr('حذف', 'Remove'), danger: true })) return;
  try { await api.del('/earnings/payout-methods/' + method); await reload(); } catch (e) { ui.fail(e); }
}
async function withdraw() {
  const methods = data.value.payoutMethods.map((m: any) => m.method);
  if (!methods.length) { ui.notify(tr('أضف طريقة استلام أولاً', 'Add a payout method first'), true); return; }
  const values = await ui.ask({
    title: tr('طلب سحب', 'Withdraw'), confirmLabel: tr('إرسال الطلب', 'Request'),
    fields: [
      { name: 'amount', type: 'decimal', value: (Number(data.value.availableMinor) / 1000).toFixed(3), label: tr('المبلغ (د.أ)', 'Amount (JOD)'), help: tr(`الحد الأدنى ${jod(data.value.minWithdrawalMinor)}`, `Minimum ${jod(data.value.minWithdrawalMinor)}`) },
      { name: 'method', type: 'select', label: tr('طريقة الاستلام', 'Payout method'), options: methods.map((m: string) => ({ value: m, label: label(payoutNames, m) })) },
    ],
  });
  if (!values) return;
  const amountMinor = Math.round(Number(values.amount) * 100) * 10;
  if (!(amountMinor > 0)) { ui.notify(tr('أدخل مبلغاً صحيحاً', 'Enter a valid amount'), true); return; }
  try {
    await api.post('/earnings/withdrawals', { amountMinor, method: values.method, requestId: crypto.randomUUID() });
    ui.notify(tr('تم إرسال طلب السحب. سيتم التحويل بعد المراجعة.', 'Withdrawal requested. It will be sent after review.'));
    await reload();
  } catch (e) { ui.fail(e); }
}
async function cancel(id: string) {
  if (!await ui.ask({ title: tr('إلغاء طلب السحب؟', 'Cancel this withdrawal?'), confirmLabel: tr('إلغاء الطلب', 'Cancel request'), cancelLabel: tr('تراجع', 'Back'), danger: true })) return;
  try { await api.post(`/earnings/withdrawals/${id}/cancel`); await reload(); } catch (e) { ui.fail(e); }
}
function status(w: any) {
  if (w.status === 'pending') return tr('بانتظار التحويل', 'Waiting to be sent');
  if (w.status === 'paid') return tr(`تم التحويل · ${w.payout_reference}`, `Sent · ${w.payout_reference}`);
  if (w.status === 'rejected') return tr(`مرفوض: ${w.reject_reason}`, `Rejected: ${w.reject_reason}`);
  return tr('ملغى', 'Cancelled');
}
</script>
<template>
  <div class="stack">
    <h1>{{ tr('أرباح الهدايا والسحب', 'Gift earnings') }}</h1>
    <AppState :loading="loading" :error="error" :has-data="!!data" @retry="reload">
      <div class="card center">
        <p class="muted">{{ tr('متاح للسحب', 'Available') }}</p>
        <p class="big" dir="ltr">{{ jod(data.availableMinor) }}</p>
        <p v-if="Number(data.heldMinor) > 0">{{ tr(`قيد الانتظار ${jod(data.heldMinor)} (تُتاح بعد ${data.holdDays} أيام)`, `${jod(data.heldMinor)} on hold (available after ${data.holdDays} days)`) }}</p>
        <p class="muted small">{{ tr(`رسوم المنصة ${data.feePercent}% تُخصم عند استلام الهدية`, `A ${data.feePercent}% platform fee is taken when a gift arrives`) }}</p>
        <button v-if="data.canWithdraw" type="button" class="btn" @click="withdraw">{{ tr('طلب سحب', 'Withdraw') }}</button>
        <p v-else class="notice">{{ label(reasons, data.reason) }}</p>
      </div>
      <h2>{{ tr('طرق الاستلام', 'Payout methods') }}</h2>
      <ul class="list">
        <li v-for="(_, m) in payoutNames" :key="m" class="item">
          <span class="grow"><strong>{{ label(payoutNames, String(m)) }}</strong>
            <span class="muted">{{ saved(String(m)) ? `${saved(String(m)).account} · ${saved(String(m)).holder_name}` : tr('غير مضاف', 'Not added') }}</span></span>
          <button type="button" class="btn btn-sm btn-outline" @click="editMethod(String(m))">{{ saved(String(m)) ? tr('تعديل', 'Edit') : tr('إضافة', 'Add') }}</button>
          <button v-if="saved(String(m))" type="button" class="btn btn-sm btn-outline" @click="removeMethod(String(m))">{{ tr('حذف', 'Remove') }}</button>
        </li>
      </ul>
      <h2>{{ tr('طلبات السحب', 'Withdrawals') }}</h2>
      <p v-if="!data.withdrawals.length" class="muted">{{ tr('لا توجد طلبات.', 'None yet.') }}</p>
      <ul v-else class="list">
        <li v-for="w in data.withdrawals" :key="w.id" class="item">
          <span class="grow"><strong><bdi>{{ jod(w.amount_minor) }}</bdi> · {{ label(payoutNames, w.method) }}</strong><span class="muted">{{ status(w) }}</span></span>
          <button v-if="w.status === 'pending'" type="button" class="btn btn-sm btn-outline" @click="cancel(w.id)">{{ tr('إلغاء', 'Cancel') }}</button>
        </li>
      </ul>
      <h2>{{ tr('السجل', 'History') }}</h2>
      <p v-if="!data.history.length" class="muted">{{ tr('لا توجد حركات بعد.', 'No activity yet.') }}</p>
      <ul v-else class="list">
        <li v-for="(h, i) in data.history" :key="i" class="item">
          <span class="grow"><span>{{ label(historyNames, h.reason) }}</span><span class="muted">{{ formatDate(h.created_at, locale, false) }}</span></span>
          <strong dir="ltr">{{ jod(h.amount_minor) }}</strong>
        </li>
      </ul>
    </AppState>
  </div>
</template>

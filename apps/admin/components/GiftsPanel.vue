<script setup lang="ts">
// Gifts and withdrawals: on/off, fee, hold, minimum, gift prices, and the manual payout queue.
const props = defineProps<{ ar: boolean; call: (path: string, body?: Record<string, unknown>, method?: 'GET' | 'POST' | 'PUT') => Promise<any> }>();
const t = (a: string, e: string) => props.ar ? a : e;
const data = ref<any>(null), busy = ref(false), error = ref(''), success = ref('');
const form = reactive({ enabled: false, feePercent: 10, holdDays: 7, minWithdrawal: '10.000', verifiedOnly: true });
const types = ref<any[]>([]);
const refs = reactive<Record<string, string>>({}), reasons = reactive<Record<string, string>>({}), checked = reactive<Record<string, boolean>>({});
const jod = (fils: number) => (Number(fils) / 1000).toFixed(3) + ' ' + t('د.أ', 'JOD');
const methodName: Record<string, [string, string]> = { cliq: ['كليك', 'CliQ'], zaincash: ['زين كاش', 'Zain Cash'], orange_money: ['أورنج موني', 'Orange Money'] };
const err = (e: any) => { const d = e?.data; return String(d?.issues?.map?.((i: any) => `${i.path}: ${i.message}`).join(' · ') || (d?.minimumCoinCost ? `${d.message} (≥ ${d.minimumCoinCost})` : d?.message) || e?.message || e); };
async function load() {
  error.value = '';
  try {
    data.value = await props.call('/gifts');
    const s = data.value.settings;
    Object.assign(form, { enabled: s.enabled, feePercent: Number(s.fee_percent), holdDays: s.hold_days, minWithdrawal: (s.min_withdrawal_minor / 1000).toFixed(3), verifiedOnly: s.verified_only });
    types.value = data.value.giftTypes.map((g: any) => ({ ...g, value: (g.value_minor / 1000).toFixed(3) }));
  } catch (e) { error.value = err(e); }
}
onMounted(load);
async function run(fn: () => Promise<unknown>, done: string) {
  busy.value = true; error.value = ''; success.value = '';
  try { await fn(); success.value = done; await load(); } catch (e) { error.value = err(e); } finally { busy.value = false; }
}
function saveSettings() {
  if (form.enabled && !data.value.settings.enabled && !window.confirm(t('تفعيل الهدايا يعني أن الأعضاء سيطلبون سحب أموال حقيقية. هل راجعت الترخيص والشروط مع مستشاريك؟', 'Turning gifts on means members will request real money. Have you confirmed licensing and terms with your advisers?'))) return;
  return run(() => props.call('/gifts/settings', { enabled: form.enabled, feePercent: Number(form.feePercent), holdDays: Number(form.holdDays),
    minWithdrawalMinor: Math.round(Number(form.minWithdrawal) * 1000), verifiedOnly: form.verifiedOnly }, 'PUT'), t('تم الحفظ', 'Saved'));
}
const saveType = (g: any) => run(() => props.call('/gifts/types/' + g.id, { nameAr: g.name_ar, nameEn: g.name_en, emoji: g.emoji, coinCost: Number(g.coin_cost),
  valueMinor: Math.round(Number(g.value) * 1000), sortOrder: Number(g.sort_order), active: g.active }, 'PUT'), t('تم حفظ الهدية', 'Gift saved'));
function markPaid(w: any) {
  if (!window.confirm(t(`تأكيد أنك حوّلت ${jod(w.amount_minor)} إلى ${w.account}؟`, `Confirm you sent ${jod(w.amount_minor)} to ${w.account}?`))) return;
  return run(() => props.call(`/gifts/withdrawals/${w.id}/paid`, { payoutReference: refs[w.id] }, 'POST'), t('تم تسجيل التحويل', 'Payout recorded'));
}
function reject(w: any) {
  if (!window.confirm(t('رفض الطلب وإعادة المبلغ لرصيد العضو؟', 'Reject and return the amount to the member’s balance?'))) return;
  return run(() => props.call(`/gifts/withdrawals/${w.id}/reject`, { reason: reasons[w.id] }, 'POST'), t('تم الرفض', 'Rejected'));
}
const coinWorth = (g: any) => data.value?.cheapestFilsPerCoin ? Number(g.coin_cost) * data.value.cheapestFilsPerCoin / 1000 : null;
</script>
<template>
  <div>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-if="success" class="success" role="status">{{ success }}</p>
    <section v-if="data" class="metrics">
      <div class="card"><small>{{ t('هدايا آخر 30 يوماً', 'Gifts, 30 days') }}</small><strong>{{ data.stats.gifts_30d }}</strong></div>
      <div class="card"><small>{{ t('قيمة الهدايا', 'Gift value') }}</small><strong>{{ jod(data.stats.gift_value_30d) }}</strong></div>
      <div class="card"><small>{{ t('رسوم المنصة', 'Platform fees') }}</small><strong>{{ jod(data.stats.fees_30d) }}</strong></div>
      <div class="card"><small>{{ t('مستحق للأعضاء', 'Owed to members') }}</small><strong>{{ jod(data.stats.owed_to_members) }}</strong></div>
      <div class="card"><small>{{ t('سحوبات بانتظار الدفع', 'Withdrawals waiting') }}</small><strong>{{ jod(data.stats.pending_withdrawals) }}</strong></div>
      <div class="card"><small>{{ t('مدفوع آخر 30 يوماً', 'Paid out, 30 days') }}</small><strong>{{ jod(data.stats.paid_30d) }}</strong></div>
    </section>

    <section v-if="data" class="card">
      <h2>{{ t('طلبات السحب', 'Withdrawal requests') }}</h2>
      <p class="subtle">{{ t('حوّل المبلغ بنفسك عبر كليك أو زين كاش أو أورنج موني، ثم أدخل رقم الحوالة. تحقق أن الاسم يطابق الهوية الموثقة.', 'Send the money yourself by CliQ, Zain Cash or Orange Money, then enter the transfer reference. Check the name matches the verified ID.') }}</p>
      <p v-if="!data.withdrawals.length" class="subtle">{{ t('لا توجد طلبات', 'No requests') }}</p>
      <article v-for="w in data.withdrawals" :key="w.id" class="review">
        <div><strong>{{ jod(w.amount_minor) }} · {{ t(methodName[w.method]![0], methodName[w.method]![1]) }} · <code>{{ w.account }}</code></strong>
          <small>{{ w.holder_name }} · {{ w.display_name }} <b v-if="w.verified">✓</b> · {{ new Date(w.created_at).toLocaleString(ar ? 'ar-JO' : 'en-GB') }} · <b :class="w.status">{{ w.status }}</b></small>
          <small>{{ t('هدايا مستلمة', 'Gifts received') }}: {{ w.gifts_received }} {{ t('من', 'from') }} {{ w.distinct_senders }} {{ t('أشخاص', 'people') }}
            <span v-if="w.open_reports" class="danger-text"> · {{ t('بلاغات مفتوحة', 'Open reports') }}: {{ w.open_reports }}</span></small></div>
        <template v-if="w.status === 'pending'">
          <label>{{ t('رقم الحوالة', 'Transfer reference') }}<input v-model="refs[w.id]" /></label>
          <label class="check"><input v-model="checked[w.id]" type="checkbox" />{{ t('تم التحويل والاسم مطابق للهوية', 'Money sent and name matches the verified ID') }}</label>
          <label>{{ t('سبب الرفض', 'Reason if rejecting') }}<input v-model="reasons[w.id]" /></label>
          <div class="actions">
            <button :disabled="busy || !checked[w.id] || (refs[w.id] ?? '').length < 4" @click="markPaid(w)">{{ t('تم الدفع', 'Mark paid') }}</button>
            <button class="ghost" :disabled="busy || (reasons[w.id] ?? '').length < 3" @click="reject(w)">{{ t('رفض', 'Reject') }}</button>
          </div>
        </template>
      </article>
    </section>

    <section v-if="data" class="card">
      <h2>{{ t('إعدادات الهدايا', 'Gift settings') }}</h2>
      <div class="grid">
        <label class="check"><input v-model="form.enabled" type="checkbox" />{{ t('تفعيل الهدايا في المحادثة', 'Gifts in chat on') }}</label>
        <label>{{ t('رسوم المنصة %', 'Platform fee %') }}<input v-model.number="form.feePercent" type="number" min="0" max="50" step="0.5" /></label>
        <label>{{ t('مدة الحجز (أيام)', 'Hold before withdrawal (days)') }}<input v-model.number="form.holdDays" type="number" min="0" max="60" /></label>
        <label>{{ t('الحد الأدنى للسحب (د.أ)', 'Minimum withdrawal (JOD)') }}<input v-model="form.minWithdrawal" inputmode="decimal" /></label>
        <label class="check"><input v-model="form.verifiedOnly" type="checkbox" />{{ t('السحب للحسابات الموثقة فقط', 'Verified accounts only') }}</label>
      </div>
      <div class="actions"><button :disabled="busy" @click="saveSettings">{{ t('حفظ', 'Save') }}</button></div>
    </section>

    <section v-if="data" class="card">
      <h2>{{ t('أنواع الهدايا', 'Gift types') }}</h2>
      <p class="subtle">{{ t('يجب أن تساوي تكلفة العملات قيمة الهدية على الأقل بسعر أرخص باقة، وإلا يمكن تحويل عملات رخيصة إلى نقود.', 'Coin cost must be worth at least the gift value at the cheapest coin pack, or cheap coins could be turned into cash.') }}</p>
      <article v-for="g in types" :key="g.id" class="review grid">
        <label>{{ t('الرمز', 'Emoji') }}<input v-model="g.emoji" maxlength="8" /></label>
        <label>{{ t('الاسم بالعربية', 'Arabic name') }}<input v-model="g.name_ar" /></label>
        <label>{{ t('الاسم بالإنجليزية', 'English name') }}<input v-model="g.name_en" /></label>
        <label>{{ t('القيمة (د.أ)', 'Value (JOD)') }}<input v-model="g.value" inputmode="decimal" /></label>
        <label>{{ t('تكلفة العملات', 'Coin cost') }}<input v-model.number="g.coin_cost" type="number" min="1" />
          <small v-if="coinWorth(g) !== null">≈ {{ coinWorth(g)!.toFixed(3) }} {{ t('د.أ بأرخص باقة', 'JOD at the cheapest pack') }}</small></label>
        <label class="check"><input v-model="g.active" type="checkbox" />{{ t('متاحة', 'Active') }}</label>
        <button :disabled="busy" @click="saveType(g)">{{ t('حفظ', 'Save') }}</button>
      </article>
    </section>
  </div>
</template>
<style scoped>
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; align-items: end; }
.danger-text { color: #a12828; } .paid { color: #1d6b4f; } .rejected, .cancelled { color: #a12828; } .pending { color: #8a5a00; }
code { background: #f3f6f4; padding: 2px 6px; border-radius: 6px; }
</style>

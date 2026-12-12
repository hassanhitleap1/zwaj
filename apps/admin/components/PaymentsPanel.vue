<script setup lang="ts">
// Payments & coins settings: Stripe / HyperPay providers, coin packs, coin costs, plan coins, support adjustments.
const props = defineProps<{
  ar: boolean;
  apiUrl: string;
  call: (path: string, body?: Record<string, unknown>, method?: 'GET' | 'POST' | 'PUT') => Promise<any>;
}>();
const t = (a: string, e: string) => props.ar ? a : e;
const data = ref<any>(null), busy = ref(false), error = ref(''), success = ref('');
const forms = reactive<Record<string, any>>({});
const settings = reactive({ mobilePurchasesEnabled: false, webReturnUrl: '' });
const packs = ref<any[]>([]), costs = ref<any[]>([]), planCoins = ref<any[]>([]);
const adjust = reactive({ userId: '', delta: 0, detail: '' });
const webhookUrl = computed(() => props.apiUrl.replace(/\/$/, '') + '/api/v1/payments/webhooks/stripe');
const err = (e: any) => { const m = e?.data?.message; return Array.isArray(e?.data?.issues) && e.data.issues.length ? e.data.issues.map((i: any) => `${i.path}: ${i.message}`).join(' · ') : String(m ?? e?.message ?? e); };
const major = (minor: number, digits: number) => (Number(minor) / 10 ** Number(digits)).toFixed(Number(digits));
const toMinor = (value: string | number, digits: number) => Math.round(Number(value) * 10 ** Number(digits));
const costLabels: Record<string, [string, string]> = {
  priority_like: ['اهتمام مميز مع رسالة', 'Priority interest with a note'],
  extra_like: ['إعجاب إضافي بعد الحد اليومي', 'Extra like after the daily limit'],
  boost: ['تعزيز الظهور 30 دقيقة', 'Boost for 30 minutes'],
  reveal_likes_day: ['كشف المعجبين ليوم', 'See who liked you for a day'],
};

async function load() {
  error.value = '';
  try {
    data.value = await props.call('/payments');
    for (const p of data.value.providers) {
      const c = p.public_config ?? {};
      forms[p.id] = { enabled: p.enabled, mode: p.mode, publishableKey: c.publishableKey ?? '', entityId: c.entityId ?? '', madaEntityId: c.madaEntityId ?? '',
        brands: c.brands ?? ['VISA', 'MASTER'], secretKey: '', webhookSecret: '' };
    }
    settings.mobilePurchasesEnabled = Boolean(data.value.settings?.mobile_purchases_enabled);
    settings.webReturnUrl = data.value.settings?.web_return_url ?? '';
    packs.value = data.value.packs.map((k: any) => ({ ...k, prices: k.prices.map((r: any) => ({ ...r, amount: major(r.amountMinor, r.minorDigits) })) }));
    costs.value = data.value.costs.map((c: any) => ({ ...c }));
    planCoins.value = data.value.planCoins.map((p: any) => ({ ...p }));
  } catch (e) { error.value = err(e); }
}
onMounted(load);

async function run(fn: () => Promise<unknown>, done: string) {
  busy.value = true; error.value = ''; success.value = '';
  try { await fn(); success.value = done; await load(); } catch (e) { error.value = err(e); } finally { busy.value = false; }
}
function saveProvider(id: 'stripe' | 'hyperpay') {
  const f = forms[id];
  if (f.mode === 'live' && f.enabled && !window.confirm(t('سيتم تحصيل أموال حقيقية من العملاء. متابعة؟', 'Customers will be charged real money. Continue?'))) return;
  const publicConfig = id === 'stripe'
    ? (f.publishableKey ? { publishableKey: f.publishableKey.trim() } : {})
    : { entityId: f.entityId.trim(), ...(f.madaEntityId.trim() ? { madaEntityId: f.madaEntityId.trim() } : {}), brands: f.brands };
  const body: Record<string, unknown> = { enabled: f.enabled, mode: f.mode, publicConfig };
  // Secret fields are write-only: blank means "keep the saved value".
  if (f.secretKey.trim()) body.secretKey = f.secretKey.trim();
  if (id === 'stripe' && f.webhookSecret.trim()) body.webhookSecret = f.webhookSecret.trim();
  return run(() => props.call('/payments/providers/' + id, body, 'PUT'), t('تم حفظ إعدادات الدفع', 'Payment settings saved'));
}
function removeSecret(id: string, field: 'secretKey' | 'webhookSecret') {
  if (!window.confirm(t('حذف المفتاح المحفوظ؟ سيتوقف هذا المزود عن العمل.', 'Remove the saved key? This provider will stop working.'))) return;
  const f = forms[id];
  const publicConfig = id === 'stripe' ? (f.publishableKey ? { publishableKey: f.publishableKey } : {}) : { entityId: f.entityId, ...(f.madaEntityId ? { madaEntityId: f.madaEntityId } : {}), brands: f.brands };
  return run(() => props.call('/payments/providers/' + id, { enabled: field === 'secretKey' ? false : f.enabled, mode: f.mode, publicConfig, [field]: null }, 'PUT'), t('تم حذف المفتاح', 'Key removed'));
}
const saveSettings = () => run(() => props.call('/payments/settings', { mobilePurchasesEnabled: settings.mobilePurchasesEnabled, webReturnUrl: settings.webReturnUrl.trim() || null }, 'PUT'), t('تم الحفظ', 'Saved'));
const savePack = (k: any) => run(() => props.call('/payments/packs/' + k.id, { coins: Number(k.coins), sortOrder: Number(k.sort_order), active: k.active,
  prices: k.prices.map((r: any) => ({ country: r.country, currency: r.currency, amountMinor: toMinor(r.amount, r.minorDigits), minorDigits: Number(r.minorDigits) })) }, 'PUT'), t('تم حفظ الباقة', 'Pack saved'));
const addPack = () => packs.value.push({ id: '', coins: 100, sort_order: packs.value.length + 1, active: false, prices: [{ country: 'JO', currency: 'JOD', minorDigits: 3, amount: '' }], isNew: true });
const saveCost = (c: any) => run(() => props.call('/payments/costs/' + c.action, { cost: Number(c.cost), active: c.active }, 'PUT'), t('تم الحفظ', 'Saved'));
const savePlanCoins = (p: any) => run(() => props.call('/payments/plan-coins/' + p.id, { monthlyCoins: Number(p.monthly_coins) }, 'PUT'), t('تم الحفظ', 'Saved'));
function sendAdjust() {
  if (!window.confirm(t(`تعديل رصيد المستخدم بمقدار ${adjust.delta} عملة؟`, `Change this user's balance by ${adjust.delta} coins?`))) return;
  return run(() => props.call('/payments/coins/adjust', { userId: adjust.userId.trim(), delta: Number(adjust.delta), detail: adjust.detail.trim(), requestId: crypto.randomUUID() }, 'POST'),
    t('تم تعديل الرصيد', 'Balance updated')).then(() => { adjust.userId = ''; adjust.delta = 0; adjust.detail = ''; });
}
</script>

<template>
  <div class="payments-panel">
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-if="success" class="success" role="status">{{ success }}</p>
    <p v-if="!data && !error" class="subtle">{{ t('جارٍ التحميل…', 'Loading…') }}</p>
    <template v-if="data">
      <section class="card">
        <h2>{{ t('الإيرادات هذا الشهر', 'Card payments this month') }}</h2>
        <p class="subtle">{{ t('مدفوعات أكدها مزود الدفع، قبل الرسوم والضرائب.', 'Confirmed by the provider, before fees and taxes.') }}</p>
        <p v-if="!data.revenue.length" class="subtle">{{ t('لا توجد مدفوعات بعد', 'No payments yet') }}</p>
        <div v-for="r in data.revenue" :key="r.provider + r.mode + r.currency" class="money">
          {{ major(r.amount_minor, r.minor_digits) }} {{ r.currency }} <small>· {{ r.provider }} · {{ r.mode }} · {{ r.payments }}</small>
        </div>
      </section>

      <section class="card">
        <h2>{{ t('الإعدادات العامة', 'General') }}</h2>
        <label>{{ t('رابط العودة بعد الدفع (صفحة المحفظة في نسخة الويب)', 'Return URL after payment (wallet page of the web app)') }}
          <input v-model="settings.webReturnUrl" type="url" placeholder="https://app.example.com/coins" /></label>
        <label class="check"><input v-model="settings.mobilePurchasesEnabled" type="checkbox" />
          {{ t('السماح بالشراء من تطبيقات الجوال', 'Allow purchases inside the mobile apps') }}</label>
        <p class="subtle warn">{{ t('تشترط Apple وGoogle استخدام نظام الشراء داخل التطبيق لبيع العملات الرقمية. فعّل هذا فقط بعد التأكد من سياسات المتاجر.', 'Apple and Google require their own in-app purchase for digital coins. Turn this on only after checking store rules.') }}</p>
        <div class="actions"><button :disabled="busy" @click="saveSettings">{{ t('حفظ', 'Save') }}</button></div>
      </section>

      <section v-for="p in data.providers" :key="p.id" class="card">
        <h2>{{ p.id === 'stripe' ? 'Stripe' : 'HyperPay' }}
          <span class="count-pill">{{ p.enabled ? t('مفعّل', 'On') : t('متوقف', 'Off') }} · {{ p.mode }}</span></h2>
        <div class="grid">
          <label class="check"><input v-model="forms[p.id].enabled" type="checkbox" />{{ t('تفعيل', 'Enabled') }}</label>
          <label>{{ t('الوضع', 'Mode') }}<select v-model="forms[p.id].mode"><option value="test">{{ t('تجريبي', 'Test') }}</option><option value="live">{{ t('حقيقي', 'Live') }}</option></select></label>
          <template v-if="p.id === 'stripe'">
            <label>{{ t('المفتاح العام (اختياري)', 'Publishable key (optional)') }}<input v-model="forms.stripe.publishableKey" autocomplete="off" placeholder="pk_test_…" /></label>
          </template>
          <template v-else>
            <label>{{ t('معرّف الكيان للبطاقات', 'Card entity ID') }}<input v-model="forms.hyperpay.entityId" autocomplete="off" placeholder="8a8294…" /></label>
            <label>{{ t('معرّف كيان مدى (اختياري)', 'mada entity ID (optional)') }}<input v-model="forms.hyperpay.madaEntityId" autocomplete="off" /></label>
            <fieldset><legend>{{ t('أنواع البطاقات', 'Card brands') }}</legend>
              <label v-for="b in ['VISA','MASTER','AMEX','APPLEPAY']" :key="b" class="check"><input v-model="forms.hyperpay.brands" type="checkbox" :value="b" />{{ b }}</label>
            </fieldset>
          </template>
          <label>{{ p.id === 'stripe' ? t('المفتاح السري', 'Secret key') : t('رمز الوصول', 'Access token') }}
            <input v-model="forms[p.id].secretKey" type="password" autocomplete="new-password"
              :placeholder="p.has_secret ? t('محفوظ ', 'Saved ') + (p.secret_hint ?? '') + t(' — اتركه فارغاً للإبقاء عليه', ' — leave blank to keep') : (p.id === 'stripe' ? 'sk_test_…' : '')" />
            <button v-if="p.has_secret" type="button" class="link danger-text" :disabled="busy" @click="removeSecret(p.id, 'secretKey')">{{ t('حذف المفتاح', 'Remove key') }}</button>
          </label>
          <template v-if="p.id === 'stripe'">
            <label>{{ t('سر توقيع الـ Webhook', 'Webhook signing secret') }}
              <input v-model="forms.stripe.webhookSecret" type="password" autocomplete="new-password"
                :placeholder="p.has_webhook_secret ? t('محفوظ ', 'Saved ') + (p.webhook_secret_hint ?? '') : 'whsec_…'" /></label>
            <p class="subtle">{{ t('أضف هذا الرابط في Stripe مع حدث checkout.session.completed:', 'Add this endpoint in Stripe for checkout.session.completed:') }} <code>{{ webhookUrl }}</code></p>
          </template>
        </div>
        <p class="subtle">{{ t('المفاتيح تُحفظ مشفّرة ولا تُعرض مرة أخرى.', 'Keys are stored encrypted and are never shown again.') }}</p>
        <div class="actions"><button :disabled="busy" @click="saveProvider(p.id)">{{ t('حفظ', 'Save') }}</button></div>
      </section>

      <section class="card">
        <h2>{{ t('باقات العملات', 'Coin packs') }}</h2>
        <article v-for="k in packs" :key="k.id || 'new'" class="review">
          <div class="grid">
            <label>{{ t('المعرّف', 'ID') }}<input v-model="k.id" :disabled="!k.isNew" pattern="[a-z0-9_]{2,40}" /></label>
            <label>{{ t('عدد العملات', 'Coins') }}<input v-model.number="k.coins" type="number" min="1" /></label>
            <label>{{ t('الترتيب', 'Order') }}<input v-model.number="k.sort_order" type="number" min="0" /></label>
            <label class="check"><input v-model="k.active" type="checkbox" />{{ t('معروضة', 'Active') }}</label>
          </div>
          <div v-for="(r, i) in k.prices" :key="i" class="grid">
            <label>{{ t('الدولة', 'Country') }}<input v-model="r.country" maxlength="2" /></label>
            <label>{{ t('العملة', 'Currency') }}<input v-model="r.currency" maxlength="3" /></label>
            <label>{{ t('خانات عشرية', 'Decimals') }}<input v-model.number="r.minorDigits" type="number" min="0" max="3" /></label>
            <label>{{ t('السعر', 'Price') }}<input v-model="r.amount" inputmode="decimal" /></label>
            <button type="button" class="ghost" @click="k.prices.splice(i, 1)">{{ t('حذف', 'Remove') }}</button>
          </div>
          <div class="actions">
            <button type="button" class="ghost" @click="k.prices.push({ country: '', currency: '', minorDigits: 2, amount: '' })">{{ t('+ سعر لدولة', '+ Country price') }}</button>
            <button :disabled="busy || !k.id" @click="savePack(k)">{{ t('حفظ الباقة', 'Save pack') }}</button>
          </div>
        </article>
        <div class="actions"><button type="button" class="ghost" @click="addPack">{{ t('+ باقة جديدة', '+ New pack') }}</button></div>
      </section>

      <section class="card">
        <h2>{{ t('أسعار الاستخدام بالعملات', 'What coins buy') }}</h2>
        <article v-for="c in costs" :key="c.action" class="review grid">
          <strong>{{ t(costLabels[c.action]?.[0] ?? c.action, costLabels[c.action]?.[1] ?? c.action) }}</strong>
          <label>{{ t('التكلفة', 'Cost') }}<input v-model.number="c.cost" type="number" min="1" /></label>
          <label class="check"><input v-model="c.active" type="checkbox" />{{ t('متاح', 'Available') }}</label>
          <button :disabled="busy" @click="saveCost(c)">{{ t('حفظ', 'Save') }}</button>
        </article>
        <h3>{{ t('عملات مع العضوية', 'Coins included with a membership') }}</h3>
        <article v-for="p in planCoins" :key="p.id" class="review grid">
          <strong>{{ p.name_en }}</strong>
          <label>{{ t('عملات لكل 30 يوماً', 'Coins per 30 days') }}<input v-model.number="p.monthly_coins" type="number" min="0" /></label>
          <button :disabled="busy" @click="savePlanCoins(p)">{{ t('حفظ', 'Save') }}</button>
        </article>
      </section>

      <section class="card">
        <h2>{{ t('تعديل رصيد مستخدم', 'Adjust a user’s coins') }}</h2>
        <p class="subtle">{{ t('للدعم الفني والتعويض فقط. كل تعديل يُسجَّل باسمك.', 'For support and refunds only. Every change is logged under your account.') }}</p>
        <div class="grid">
          <label>{{ t('معرّف المستخدم', 'User ID') }}<input v-model="adjust.userId" /></label>
          <label>{{ t('العملات (+ أو −)', 'Coins (+ or −)') }}<input v-model.number="adjust.delta" type="number" /></label>
          <label>{{ t('السبب', 'Reason') }}<input v-model="adjust.detail" maxlength="200" /></label>
        </div>
        <div class="actions"><button :disabled="busy || !adjust.userId || !adjust.delta || adjust.detail.length < 3" @click="sendAdjust">{{ t('تطبيق', 'Apply') }}</button></div>
      </section>

      <section class="card">
        <h2>{{ t('آخر المدفوعات', 'Recent payments') }}</h2>
        <p v-if="!data.recentPayments.length" class="subtle">{{ t('لا توجد مدفوعات', 'No payments yet') }}</p>
        <article v-for="p in data.recentPayments" :key="p.id" class="review">
          <div><strong>{{ major(p.amount_minor, p.minor_digits) }} {{ p.currency }} · {{ p.kind === 'coins' ? p.coins + ' ' + t('عملة', 'coins') : p.plan_id }}</strong>
            <small>{{ p.provider }} · {{ p.mode }} · <b :class="p.status">{{ p.status }}</b><span v-if="p.failure_code"> ({{ p.failure_code }})</span> · {{ new Date(p.created_at).toLocaleString(ar ? 'ar-JO' : 'en-GB') }}</small>
            <small>{{ p.user_id }}</small></div>
        </article>
      </section>
    </template>
  </div>
</template>

<style scoped>
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; align-items: end; margin-block: 8px; }
fieldset { border: 1px solid #d9e2dc; border-radius: 10px; padding: 8px 12px; display: flex; flex-wrap: wrap; gap: 10px; }
code { word-break: break-all; background: #f3f6f4; padding: 2px 6px; border-radius: 6px; }
.warn { color: #8a5a00; }
.link { background: none; border: 0; padding: 4px 0; text-decoration: underline; cursor: pointer; }
.danger-text { color: #a12828; }
.paid { color: #1d6b4f; } .failed, .expired { color: #a12828; } .pending { color: #8a5a00; }
h3 { margin-top: 20px; font-size: 16px; }
</style>

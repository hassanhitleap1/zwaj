<script setup lang="ts">
const { locale, local, tr } = useSakan();
const api = useApi();
const ui = useUi();
const auth = useAuth();
const { safety } = useActions();
const id = String(useRoute().params.id);
const base = '/chat/conversations/' + encodeURIComponent(id);

const peer = ref<any>(null);
const messages = reactive(new Map<string, any>());
const sorted = computed(() => [...messages.values()].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)));
const error = ref(''), loading = ref(true), more = ref(false), busy = ref(false), loadingOlder = ref(false), text = ref('');
const list = ref<HTMLElement>();
let pending: { content: string; id: string } | null = null;
let fetching = false;

const toBottom = () => nextTick(() => { if (list.value) list.value.scrollTop = list.value.scrollHeight; });
const nearBottom = () => !list.value || list.value.scrollHeight - list.value.scrollTop - list.value.clientHeight < 80;

async function latest() {
  if (fetching) return;
  fetching = true;
  try {
    const rows = await api.get(base + '/messages?limit=50');
    const stick = nearBottom();
    const fresh = rows.filter((r: any) => !messages.has(r.id));
    for (const r of rows) messages.set(r.id, r);
    if (loading.value) more.value = rows.length === 50;
    error.value = '';
    if (fresh.length) {
      if (stick || loading.value) toBottom();
      if (fresh.some((r: any) => r.sender_id !== auth.user.value?.id)) api.post(base + '/read').catch(() => {});
    }
  } catch (e: any) { error.value = e.message; }
  finally { fetching = false; loading.value = false; }
}
async function older() {
  const oldest = sorted.value[0];
  if (!oldest || loadingOlder.value) return;
  loadingOlder.value = true;
  try {
    const rows = await api.get(`${base}/messages?${new URLSearchParams({ before: oldest.created_at, beforeId: oldest.id, limit: '50' })}`);
    const height = list.value?.scrollHeight || 0;
    for (const r of rows) messages.set(r.id, r);
    more.value = rows.length === 50;
    await nextTick();
    if (list.value) list.value.scrollTop += list.value.scrollHeight - height;
  } catch (e) { ui.fail(e); }
  loadingOlder.value = false;
}
async function send() {
  const content = text.value.trim();
  if (!content || busy.value) return;
  // Retrying the same text reuses its id so it cannot be sent twice.
  if (pending?.content !== content) pending = { content, id: crypto.randomUUID() };
  busy.value = true;
  try {
    const row = await api.post(base + '/messages', { content, clientMessageId: pending.id });
    messages.set(row.id, row);
    if (text.value.trim() === content) text.value = '';
    pending = null;
    toBottom();
  } catch (e: any) {
    if (e.code === 'New member message limit reached' || e.code === 'Daily message limit reached') await offerPlans(e.message);
    else ui.fail(e);
  }
  busy.value = false;
}
async function offerPlans(message: string) {
  const open = await ui.ask({ title: tr('وصلت حد الرسائل', 'Message limit reached'), message, confirmLabel: tr('شاهد العضويات', 'See plans'), cancelLabel: tr('لاحقاً', 'Later') });
  if (open) await navigateTo(local('app/plans'));
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
}
async function gift() {
  try {
    const catalog = await api.get('/gifts/catalog');
    if (!catalog.enabled) { ui.notify(tr('الهدايا غير متاحة حالياً', 'Gifts are not available'), true); return; }
    const picked = await ui.choose({
      title: tr('إرسال هدية', 'Send a gift'),
      message: tr(`رصيدك من العملات المشتراة: ${catalog.purchasedBalance}. الهدايا تُدفع بالعملات المشتراة فقط؛ لا تُرسل هدايا تحت ضغط أو لشخص لا تعرفه جيداً.`,
        `Purchased coins: ${catalog.purchasedBalance}. Gifts use purchased coins only. Never send gifts under pressure or to someone you don’t know well.`),
      options: catalog.gifts.map((g: any) => ({ key: g.id, icon: g.emoji, label: locale.value === 'ar' ? g.name_ar : g.name_en, hint: tr(`${g.coin_cost} عملة`, `${g.coin_cost} coins`) })),
    });
    const chosen = catalog.gifts.find((g: any) => g.id === picked);
    if (!chosen) return;
    const ok = await ui.ask({
      title: tr(`إرسال ${chosen.name_ar}؟`, `Send ${chosen.name_en}?`), confirmLabel: tr('إرسال', 'Send'),
      message: tr(`سيتم خصم ${chosen.coin_cost} عملة من رصيدك.`, `${chosen.coin_cost} coins will be taken from your balance.`),
    });
    if (!ok) return;
    await api.post('/gifts/send', { conversationId: id, giftType: chosen.id, requestId: crypto.randomUUID() });
    ui.notify(tr('تم إرسال الهدية', 'Gift sent'));
    await latest();
    toBottom();
  } catch (e) { ui.fail(e); }
}
async function photo() {
  try {
    const { photo } = await api.get('/photos/' + peer.value.peer_id);
    if (!photo) { ui.notify(tr('الصورة غير متاحة أو لم يوافق صاحبها على مشاركتها.', 'This photo is unavailable or the owner has not shared it.')); return; }
    await ui.ask({ title: peer.value.peer_name, image: photo, hideConfirm: true, cancelLabel: tr('إغلاق', 'Close') });
  } catch (e) { ui.fail(e); }
}
async function protect() {
  if (await safety(peer.value.peer_id, peer.value.peer_name)) await navigateTo(local('app/chats'));
}
onMounted(async () => {
  try {
    peer.value = (await api.get('/chat/conversations')).find((c: any) => c.id === id) || null;
    if (!peer.value) { error.value = tr('المحادثة غير متاحة', 'Conversation unavailable'); loading.value = false; return; }
    await latest();
    api.post(base + '/read').catch(() => {});
  } catch (e: any) { error.value = e.message; loading.value = false; }
});
usePoll(() => { if (peer.value) latest(); }, 4000);
</script>
<template>
  <div class="chat">
    <header class="row">
      <NuxtLink :to="local('app/chats')" class="icon-btn" :aria-label="tr('رجوع للمحادثات', 'Back to chats')">{{ locale === 'ar' ? '→' : '←' }}</NuxtLink>
      <h1 class="grow ellipsis">{{ peer?.peer_name || tr('محادثة', 'Chat') }}</h1>
      <template v-if="peer">
        <button type="button" class="icon-btn" :aria-label="tr('الصورة الشخصية', 'Profile photo')" @click="photo">🖼️</button>
        <button type="button" class="icon-btn" :aria-label="tr('حظر أو إبلاغ', 'Block or report')" @click="protect">⋯</button>
      </template>
    </header>
    <p class="notice small">{{ tr('حافظ على خصوصيتك. لا ترسل المال خارج التطبيق ولا تشارك بيانات حساسة.', 'Protect your privacy. Never send money outside the app or share sensitive information.') }}</p>
    <p v-if="error" class="notice error" role="alert">{{ error }}</p>
    <div ref="list" class="messages" role="log" aria-live="polite" tabindex="0" :aria-label="tr('الرسائل', 'Messages')">
      <div v-if="loading" class="loading"><span class="spinner" aria-hidden="true" /></div>
      <button v-if="more" type="button" class="btn btn-sm btn-outline" :disabled="loadingOlder" @click="older">{{ tr('رسائل أقدم', 'Older messages') }}</button>
      <p v-if="!loading && !error && !sorted.length" class="empty">{{ tr('ابدأ بتحية محترمة.', 'Start with a respectful greeting.') }}</p>
      <div v-for="m in sorted" :key="m.id" class="bubble" :class="{ mine: m.sender_id === auth.user.value?.id, gift: m.gift_id }">
        <span>{{ m.content }}</span><time :datetime="m.created_at">{{ formatDate(m.created_at, locale) }}</time>
      </div>
    </div>
    <form v-if="peer" class="composer" @submit.prevent="send">
      <button type="button" class="icon-btn" :aria-label="tr('إرسال هدية', 'Send a gift')" @click="gift">🎁</button>
      <textarea v-model="text" class="input grow" rows="1" maxlength="4000" :aria-label="tr('الرسالة', 'Message')" :placeholder="tr('اكتب رسالة…', 'Write a message…')" @keydown="onKey" />
      <button type="submit" class="btn btn-sm" :disabled="busy || !text.trim()">{{ tr('إرسال', 'Send') }}</button>
    </form>
  </div>
</template>

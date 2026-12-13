<script setup lang="ts">
const { local, tr } = useSakan();
const api = useApi();
const ui = useUi();
const { spend } = useActions();
const me = useState<any>('me');
const profile = computed(() => me.value.profile);
const links = computed(() => [
  ['profile', '✏️', tr('تعديل ملفي', 'Edit my profile')],
  ['preferences', '🎯', tr('تفضيلات شريك الحياة', 'Partner preferences')],
  ['photo', '🖼️', tr('الصورة والخصوصية', 'Photo and privacy')],
  ['verification', '✅', tr('توثيق الحساب', 'Account verification')],
  ['plans', '👑', tr('العضوية والاشتراكات', 'Membership and plans')],
  ['wallet', '🪙', tr('محفظة العملات', 'Coins wallet')],
  ['earnings', '🎁', tr('أرباح الهدايا والسحب', 'Gift earnings and withdrawals')],
  ['picks', '✨', tr('اختيارات اليوم', "Today's picks")],
  ['notifications', '🔔', tr('الإشعارات', 'Notifications')],
] as const);
const busy = ref(false);
async function boost() {
  busy.value = true;
  const done = () => ui.notify(tr('تم تفعيل التعزيز', 'Boost activated'));
  try { await api.post('/discovery/boost'); done(); }
  catch (e: any) {
    // No membership boosts left: offer one with coins.
    if (e.status !== 403) ui.fail(e);
    else if (await spend('boost', tr('تعزيز الظهور بالعملات؟', 'Boost with coins?'), () => api.post('/coins/boost', { requestId: crypto.randomUUID() }))) done();
  }
  busy.value = false;
}
</script>
<template>
  <div class="stack">
    <h1>{{ tr('حسابي', 'My account') }}</h1>
    <div class="card row">
      <span class="avatar" aria-hidden="true">{{ Array.from(String(profile.display_name))[0] }}</span>
      <div class="grow"><strong>{{ profile.display_name }}</strong>
        <p class="muted">{{ profile.verified_at ? tr('حساب موثق', 'Verified') : tr('حساب غير موثق', 'Not verified') }}</p></div>
    </div>
    <ul class="list">
      <li v-for="[path, icon, label] in links" :key="path"><NuxtLink class="item" :to="local('app/' + path)"><span aria-hidden="true">{{ icon }}</span><span class="grow">{{ label }}</span></NuxtLink></li>
      <li><button type="button" class="item" :disabled="busy" @click="boost"><span aria-hidden="true">🚀</span><span class="grow">{{ tr('تعزيز الظهور لمدة 30 دقيقة', 'Boost visibility for 30 minutes') }}</span></button></li>
    </ul>
  </div>
</template>

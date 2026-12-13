<script setup lang="ts">
const { local, tr } = useSakan();
const api = useApi();
const ui = useUi();
const { like, priorityLike, safety } = useActions();
const { data: people, error, loading, reload } = useLoad(() => api.get('/discovery/recommendations?limit=10'));
const today = useLoad(() => api.get('/engagement/today'));
const busy = ref('');

async function run(id: string, action: () => Promise<boolean>) {
  busy.value = id;
  if (await action()) {
    people.value = people.value.filter((p: any) => p.id !== id);
    today.reload();
  }
  busy.value = '';
}
async function checkIn() {
  busy.value = 'checkin';
  try {
    const r = await api.post('/engagement/check-in');
    ui.notify(r.alreadyCheckedIn ? tr('سجلت حضورك اليوم', 'Already checked in today')
      : tr(`+${r.coinsEarned} عملة · ${r.streak} يوم متتالي`, `+${r.coinsEarned} coins · ${r.streak}-day streak`));
    await today.reload();
  } catch (e) { ui.fail(e); }
  busy.value = '';
}
</script>
<template>
  <div class="stack">
    <div class="banner">
      <h1>{{ tr('ترشيحات مناسبة لك', 'Selected for you') }}</h1>
      <p>{{ tr('بناءً على تفضيلات الطرفين. ابدأ بالتعارف حين يكون الاهتمام متبادلاً.', 'Based on mutual preferences. Start a conversation when interest is mutual.') }}</p>
    </div>
    <section v-if="today.data.value" class="card" :aria-label="tr('نشاط اليوم', 'Today')">
      <div class="row">
        <strong class="grow">🔥 {{ tr(`سلسلة الحضور: ${today.data.value.streak} يوم`, `Streak: ${today.data.value.streak} days`) }}</strong>
        <button v-if="!today.data.value.checkedIn" type="button" class="btn btn-sm" :disabled="busy === 'checkin'" @click="checkIn">{{ tr('سجّل حضورك', 'Check in') }} +{{ today.data.value.nextReward }}</button>
        <span v-else class="tag">✓ {{ tr('تم اليوم', 'Done today') }}</span>
      </div>
      <p v-if="!today.data.value.checkedIn || today.data.value.checkInsToBonus > 1" class="muted small">{{ tr(`مكافأة إضافية بعد ${today.data.value.checkInsToBonus} تسجيل`, `Bonus in ${today.data.value.checkInsToBonus} check-ins`) }}</p>
      <div class="chips">
        <NuxtLink v-if="Number(today.data.value.likesWaiting)" class="tag" :to="local('app/likes')">💛 {{ tr(`${today.data.value.likesWaiting} اهتمام بانتظارك`, `${today.data.value.likesWaiting} likes waiting`) }}</NuxtLink>
        <NuxtLink v-if="Number(today.data.value.newMatches)" class="tag" :to="local('app/chats')">🤝 {{ tr(`${today.data.value.newMatches} توافق جديد`, `${today.data.value.newMatches} new matches`) }}</NuxtLink>
        <NuxtLink v-if="Number(today.data.value.repliesWaiting)" class="tag" :to="local('app/chats')">💬 {{ tr(`${today.data.value.repliesWaiting} رسالة تنتظر ردك`, `${today.data.value.repliesWaiting} replies waiting`) }}</NuxtLink>
        <NuxtLink class="tag gold" :to="local('app/picks')">✨ {{ tr('اختيارات اليوم', "Today's picks") }}</NuxtLink>
      </div>
    </section>
    <div class="row">
      <h2 class="grow">{{ tr('اكتشف اليوم', 'Discover today') }}</h2>
      <button type="button" class="btn btn-sm btn-outline" :disabled="loading" @click="reload">{{ tr('تحديث', 'Refresh') }}</button>
    </div>
    <AppState :loading="loading" :error="error" :has-data="!!people" @retry="reload">
      <div v-if="!people.length" class="empty">
        <p>{{ tr('لا توجد ترشيحات جديدة الآن. حدّث تفضيلاتك أو عد لاحقاً.', 'No new matches right now. Update your preferences or check back later.') }}</p>
        <NuxtLink class="btn btn-sm" :to="local('app/preferences')">{{ tr('التفضيلات', 'Preferences') }}</NuxtLink>
      </div>
      <AppPerson v-for="p in people" :key="p.id" :person="p">
        <button type="button" class="btn btn-sm grow" :disabled="busy === p.id" @click="run(p.id, () => like(p.id))">♡ {{ tr('أبدي اهتماماً', 'Show interest') }}</button>
        <button type="button" class="btn btn-sm btn-outline" :disabled="busy === p.id" @click="run(p.id, () => priorityLike(p.id))">★ {{ tr('اهتمام مميز', 'Priority') }}</button>
        <button type="button" class="btn btn-sm btn-outline" :aria-label="tr(`حظر أو إبلاغ: ${p.display_name}`, `Block or report ${p.display_name}`)" @click="run(p.id, () => safety(p.id, p.display_name))">⋯</button>
      </AppPerson>
    </AppState>
  </div>
</template>

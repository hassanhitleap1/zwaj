<script setup lang="ts">
const { locale, local, tr } = useSakan();
const api = useApi();
const { like, safety, spend } = useActions();
const { data, error, loading, reload } = useLoad(() => api.get('/discovery/likes'));
async function reveal() {
  const bought = await spend('reveal_likes_day', tr('معرفة المعجبين ليوم؟', 'See who liked you for a day?'),
    () => api.post('/coins/reveal-likes', { requestId: crypto.randomUUID() }));
  if (bought) await reload();
}
async function run(action: () => Promise<boolean>) { if (await action()) await reload(); }
</script>
<template>
  <div class="stack">
    <h1>{{ tr('من أبدى اهتماماً', 'Who liked you') }}</h1>
    <AppState :loading="loading" :error="error" :has-data="!!data" @retry="reload">
      <div v-if="data.locked" class="card center">
        <p class="big">{{ data.count }}</p>
        <p>{{ tr('أشخاص أبدوا اهتماماً بك', 'people are interested in you') }}<span v-if="Number(data.priorityCount)"> · {{ tr(`منهم ${data.priorityCount} مميز`, `${data.priorityCount} priority`) }}</span></p>
        <div class="actions center">
          <NuxtLink class="btn btn-sm" :to="local('app/plans')">{{ tr('اعرف من هم مع العضوية', 'See them with membership') }}</NuxtLink>
          <button type="button" class="btn btn-sm btn-outline" @click="reveal">{{ tr('اكشفهم ليوم بالعملات', 'Reveal for a day with coins') }}</button>
        </div>
      </div>
      <template v-else>
        <p v-if="data.revealEndsAt" class="notice">{{ tr('الكشف فعّال حتى ', 'Reveal active until ') }}{{ formatDate(data.revealEndsAt, locale) }}</p>
        <p v-if="!data.people.length" class="empty">{{ tr('لا يوجد اهتمام جديد بعد.', 'No interest yet.') }}</p>
        <AppPerson v-for="p in data.people" :key="p.id" :person="p" :badge="Number(p.priority) ? tr('مميز', 'Priority') : undefined">
          <button type="button" class="btn btn-sm grow" @click="run(() => like(p.id))">♡ {{ tr('بادله الاهتمام', 'Like back') }}</button>
          <button type="button" class="btn btn-sm btn-outline" :aria-label="tr(`حظر أو إبلاغ: ${p.display_name}`, `Block or report ${p.display_name}`)" @click="run(() => safety(p.id, p.display_name))">⋯</button>
        </AppPerson>
      </template>
    </AppState>
  </div>
</template>

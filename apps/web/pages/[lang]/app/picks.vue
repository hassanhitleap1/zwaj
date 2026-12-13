<script setup lang="ts">
const { tr } = useSakan();
const api = useApi();
const { like, priorityLike, safety } = useActions();
const { data, error, loading, reload } = useLoad(() => api.get('/engagement/daily-picks'));
async function run(action: () => Promise<boolean>) { if (await action()) await reload(); }
</script>
<template>
  <div class="stack">
    <h1>{{ tr('اختيارات اليوم', "Today's picks") }}</h1>
    <p class="muted">{{ tr('مجموعة صغيرة مختارة لك من ترشيحاتك، تتجدد كل يوم.', 'A short list chosen from your recommendations, new every day.') }}</p>
    <AppState :loading="loading" :error="error" :has-data="!!data" @retry="reload">
      <p v-if="!data.picks.length" class="empty">{{ tr('لا توجد اختيارات اليوم. عد غداً.', 'No picks today. Come back tomorrow.') }}</p>
      <AppPerson v-for="p in data.picks" :key="p.id" :person="p">
        <span v-if="Number(p.liked)" class="tag">✓ {{ tr('تم إرسال اهتمامك', 'Interest sent') }}</span>
        <template v-else>
          <button type="button" class="btn btn-sm grow" @click="run(() => like(p.id))">♡ {{ tr('أبدي اهتماماً', 'Show interest') }}</button>
          <button type="button" class="btn btn-sm btn-outline" @click="run(() => priorityLike(p.id))">★ {{ tr('اهتمام مميز', 'Priority') }}</button>
        </template>
        <button type="button" class="btn btn-sm btn-outline" :aria-label="tr(`حظر أو إبلاغ: ${p.display_name}`, `Block or report ${p.display_name}`)" @click="run(() => safety(p.id, p.display_name))">⋯</button>
      </AppPerson>
    </AppState>
  </div>
</template>

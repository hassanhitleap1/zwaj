<script setup lang="ts">
const { locale, tr } = useSakan();
const api = useApi();
const ui = useUi();
const { data, error, loading, reload } = useLoad(() => api.get('/trust/verification'));
async function request() {
  try { await api.post('/trust/verification'); await reload(); } catch (e) { ui.fail(e); }
}
</script>
<template>
  <div class="stack">
    <h1>{{ tr('توثيق الحساب', 'Account verification') }}</h1>
    <AppState :loading="loading" :error="error" :has-data="!!data" @retry="reload">
      <div class="card center form">
        <p class="big" aria-hidden="true">🛡️</p>
        <h2>{{ data.verified ? tr('حسابك موثق', 'Your account is verified') : tr('وثّق حسابك', 'Verify your account') }}</h2>
        <p class="muted">{{ tr('التوثيق يعتمد على مراجعة فريق المنصة. لا ترسل وثائق شخصية عبر المحادثات.', 'Verification requires a staff review. Do not send identity documents through chats.') }}</p>
        <p v-if="data.request">{{ tr('حالة الطلب: ', 'Request status: ') }}<span class="tag">{{ statusNames[data.request.status]?.[locale === 'ar' ? 0 : 1] || data.request.status }}</span></p>
        <button v-if="!data.verified && data.request?.status !== 'pending'" type="button" class="btn" @click="request">{{ tr('طلب مراجعة', 'Request review') }}</button>
      </div>
    </AppState>
  </div>
</template>

<script setup lang="ts">
const { locale, local, tr } = useSakan();
const api = useApi();
const ui = useUi();
const { data: rows, error, loading, reload } = useLoad(() => api.get('/trust/notifications'));
const kinds: Record<string, [string, string, string]> = {
  like: ['اهتمام جديد', 'New interest', 'likes'], match: ['توافق جديد', 'New match', 'chats'], message: ['رسالة جديدة', 'New message', 'chats'],
  gift: ['وصلتك هدية', 'You received a gift', 'chats'], reminder: ['محادثة تنتظر ردك', 'A chat is waiting for you', 'chats'],
  verification: ['تحديث التوثيق', 'Verification update', 'verification'], subscription: ['تحديث العضوية', 'Membership update', 'plans'],
  payout: ['تحديث طلب السحب', 'Withdrawal update', 'earnings'],
};
async function open(n: any) {
  try {
    if (!n.read_at) await api.post('/trust/notifications/read', { id: n.id });
    const target = kinds[n.kind]?.[2];
    if (!target) return reload();
    await navigateTo(local('app/' + target + (target === 'chats' && n.target_id ? '/' + n.target_id : '')));
  } catch (e) { ui.fail(e); }
}
</script>
<template>
  <div class="stack">
    <h1>{{ tr('الإشعارات', 'Notifications') }}</h1>
    <AppState :loading="loading" :error="error" :has-data="!!rows" @retry="reload">
      <p v-if="!rows.length" class="empty">{{ tr('لا توجد إشعارات', 'No notifications') }}</p>
      <ul v-else class="list">
        <li v-for="n in rows" :key="n.id">
          <button type="button" class="item" :class="{ unread: !n.read_at }" @click="open(n)">
            <span aria-hidden="true">{{ n.read_at ? '🔕' : '🔔' }}</span>
            <span class="grow"><strong>{{ kinds[n.kind]?.[locale === 'ar' ? 0 : 1] || n.kind }}</strong><span class="muted">{{ formatDate(n.created_at, locale) }}</span></span>
            <span v-if="!n.read_at" class="sr-only">{{ tr('غير مقروء', 'Unread') }}</span>
          </button>
        </li>
      </ul>
    </AppState>
  </div>
</template>

<script setup lang="ts">
const { locale, local, tr } = useSakan();
const api = useApi();
const { data: chats, error, loading, reload } = useLoad(() => api.get('/chat/conversations'));
usePoll(reload, 8000);
</script>
<template>
  <div class="stack">
    <h1>{{ tr('المحادثات', 'Chats') }}</h1>
    <AppState :loading="loading" :error="error" :has-data="!!chats" @retry="reload">
      <div v-if="!chats.length" class="empty">
        <p>{{ tr('لا توجد محادثات بعد. تبدأ المحادثة عند وجود اهتمام متبادل.', 'No chats yet. A chat opens when interest is mutual.') }}</p>
        <NuxtLink class="btn btn-sm" :to="local('app')">{{ tr('اكتشف', 'Discover') }}</NuxtLink>
      </div>
      <ul v-else class="list">
        <li v-for="c in chats" :key="c.id">
          <NuxtLink :to="local('app/chats/' + c.id)" class="item">
            <span class="avatar" aria-hidden="true">{{ Array.from(String(c.peer_name))[0] }}</span>
            <span class="grow"><strong>{{ c.peer_name }}</strong><span class="muted ellipsis">{{ c.last_message || tr('ابدأ المحادثة', 'Start a conversation') }}</span></span>
            <span class="meta">
              <small v-if="c.last_message_at" class="muted">{{ formatDate(c.last_message_at, locale, false) }}</small>
              <b v-if="Number(c.unread_count)" class="count" :aria-label="tr(`${c.unread_count} غير مقروءة`, `${c.unread_count} unread`)">{{ c.unread_count }}</b>
            </span>
          </NuxtLink>
        </li>
      </ul>
    </AppState>
  </div>
</template>

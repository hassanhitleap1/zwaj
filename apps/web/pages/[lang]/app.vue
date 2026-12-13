<script setup lang="ts">
definePageMeta({ middleware: 'auth' });
const { locale, local, tr, seo } = useSakan();
const route = useRoute();
const auth = useAuth();
const api = useApi();
seo(tr('حسابي', 'My account'), tr('منطقة أعضاء سَكَن', 'SAKAN member area'), { noindex: true });

/** undefined = loading, null = not created yet */
const me = useState<any>('me', () => undefined);
const error = ref('');
const unread = ref(0);
async function load() {
  error.value = '';
  try { me.value = await api.get('/profiles/me'); }
  catch (e: any) { if (e.status === 404) me.value = null; else error.value = e.message; }
}
async function countUnread() {
  if (!me.value) return;
  try { unread.value = (await api.get('/trust/notifications')).filter((n: any) => !n.read_at).length; } catch { /* the badge is optional */ }
}
onMounted(async () => {
  await load();
  // Card providers return to the site with ?payment=ID.
  if (route.query.payment && !route.path.endsWith('/wallet')) await navigateTo({ path: local('app/wallet'), query: { payment: route.query.payment } });
  countUnread();
});
watch(() => route.path, countUnread);
usePoll(countUnread, 45_000);

const section = computed(() => route.path.split('/')[3] || '');
const tabs = computed(() => [
  { key: '', to: local('app'), icon: '🧭', label: tr('اكتشف', 'Discover') },
  { key: 'likes', to: local('app/likes'), icon: '💛', label: tr('اهتمام', 'Likes') },
  { key: 'chats', to: local('app/chats'), icon: '💬', label: tr('دردشة', 'Chats') },
  { key: 'account', to: local('app/account'), icon: '👤', label: tr('حسابي', 'Account') },
]);
const active = (key: string) => key === 'account' ? !['', 'picks', 'likes', 'chats', 'notifications'].includes(section.value) : key === '' ? ['', 'picks'].includes(section.value) : section.value === key;
const hidden = computed(() => me.value?.profile && (!Number(me.value.profile.visible) || me.value.profile.suspended_at) && ['', 'picks', 'likes', 'chats'].includes(section.value));
const other = computed(() => ({ path: route.path.replace(/^\/(ar|en)/, locale.value === 'ar' ? '/en' : '/ar'), query: route.query }));
async function logout() { await auth.signOut(); await navigateTo(local('login')); }
</script>
<template>
  <div class="member">
    <header class="member-top">
      <div class="member-bar">
        <NuxtLink :to="local('app')" class="logo">سَكَن</NuxtLink>
        <nav v-if="me" class="member-tabs" :aria-label="tr('أقسام حسابك', 'Member sections')">
          <NuxtLink v-for="t in tabs" :key="t.key" :to="t.to" :class="{ active: active(t.key) }" :aria-current="active(t.key) ? 'page' : undefined">
            <span aria-hidden="true">{{ t.icon }}</span>{{ t.label }}
          </NuxtLink>
        </nav>
        <div class="member-tools">
          <NuxtLink v-if="me" :to="local('app/notifications')" class="icon-btn" :aria-label="tr(`الإشعارات (${unread} غير مقروءة)`, `Notifications (${unread} unread)`)">🔔<b v-if="unread" class="count">{{ unread > 99 ? '99+' : unread }}</b></NuxtLink>
          <NuxtLink :to="other" class="icon-btn" :lang="locale === 'ar' ? 'en' : 'ar'">{{ locale === 'ar' ? 'EN' : 'عربي' }}</NuxtLink>
          <NuxtLink :to="local()" class="icon-btn" :aria-label="tr('الموقع العام', 'Public website')" :title="tr('الموقع العام', 'Public website')">🏠</NuxtLink>
          <button type="button" class="icon-btn" @click="logout">{{ tr('خروج', 'Sign out') }}</button>
        </div>
      </div>
    </header>
    <main class="member-main">
      <div v-if="error" class="notice error" role="alert"><span>{{ error }}</span><button type="button" class="btn btn-sm btn-outline" @click="load">{{ tr('إعادة المحاولة', 'Retry') }}</button></div>
      <div v-else-if="me === undefined" class="loading" role="status"><span class="spinner" aria-hidden="true" />{{ tr('جارٍ التحميل…', 'Loading…') }}</div>
      <template v-else-if="me === null">
        <h1>{{ tr('خلينا نتعرف عليك', 'Tell us about yourself') }}</h1>
        <AppProfileForm @saved="load" />
      </template>
      <div v-else-if="hidden" class="notice">
        <span>{{ tr('ملفك غير ظاهر أو موقوف. راجع إعدادات ملفك.', 'Your profile is hidden or suspended. Review your profile settings.') }}</span>
        <NuxtLink class="btn btn-sm" :to="local('app/profile')">{{ tr('ملفي', 'My profile') }}</NuxtLink>
      </div>
      <NuxtPage v-else />
    </main>
    <AppDialogs />
  </div>
</template>

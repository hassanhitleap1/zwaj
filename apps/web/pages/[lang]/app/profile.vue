<script setup lang="ts">
const { local, tr } = useSakan();
const api = useApi();
const me = useState<any>('me');
async function saved() {
  me.value = await api.get('/profiles/me');
  await navigateTo(local('app/account'));
}
</script>
<template><div class="stack"><h1>{{ tr('ملفك الشخصي', 'Your profile') }}</h1><AppProfileForm :profile="me.profile" @saved="saved" /></div></template>

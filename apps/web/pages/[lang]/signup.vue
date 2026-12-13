<script setup lang="ts">
definePageMeta({ middleware: 'guest' });
const { tr, seo } = useSakan();
seo(tr('إنشاء حساب', 'Create account'), tr('دخول أعضاء سَكَن', 'SAKAN member access'), { noindex: true });
</script>
<template><AppAuthForm mode="signup" /></template>

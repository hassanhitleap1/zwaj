<script setup lang="ts">
definePageMeta({ middleware: 'guest' });
const { tr, seo } = useSakan();
seo(tr('تسجيل الدخول', 'Sign in'), tr('دخول أعضاء سَكَن', 'SAKAN member access'), { noindex: true });
</script>
<template><AppAuthForm mode="login" /></template>

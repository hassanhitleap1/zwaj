<script setup lang="ts">
const {local,locale,tr,startUrl}=useSakan();
const route=useRoute();
const other=computed(()=>route.path.replace(/^\/(ar|en)/,locale.value==='ar'?'/en':'/ar'));
</script>
<template><header class="container nav"><NuxtLink :to="local()" class="logo">سَكَن<small style="display:block;font-size:11px;letter-spacing:3px">SAKAN</small></NuxtLink><nav class="navlinks" :aria-label="tr('التنقل الرئيسي','Main navigation')"><NuxtLink :to="local('about')">{{tr('عن سكن','About')}}</NuxtLink><NuxtLink :to="local('how-it-works')">{{tr('كيف يعمل','How it works')}}</NuxtLink><NuxtLink :to="local('plans')">{{tr('العضويات','Plans')}}</NuxtLink><NuxtLink :to="local('blog')">{{tr('المدونة','Blog')}}</NuxtLink><NuxtLink :to="other">{{locale==='ar'?'English':'العربية'}}</NuxtLink></nav><NuxtLink class="btn" :to="startUrl" :external="startUrl.startsWith('http')">{{tr('ابدأ رحلتك','Get started')}}</NuxtLink></header></template>
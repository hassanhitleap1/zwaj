<script setup lang="ts">
const {local,locale,tr,startUrl}=useSakan();
const route=useRoute();
const auth=useAuth();
onMounted(()=>{auth.session().catch(()=>{})});
const other=computed(()=>route.path.replace(/^\/(ar|en)/,locale.value==='ar'?'/en':'/ar'));
</script>
<template><header class="container nav"><NuxtLink :to="local()" class="logo">سَكَن<small style="display:block;font-size:11px;letter-spacing:3px">SAKAN</small></NuxtLink><nav class="navlinks" :aria-label="tr('التنقل الرئيسي','Main navigation')"><NuxtLink :to="local('about')">{{tr('عن سكن','About')}}</NuxtLink><NuxtLink :to="local('how-it-works')">{{tr('كيف يعمل','How it works')}}</NuxtLink><NuxtLink :to="local('plans')">{{tr('العضويات','Plans')}}</NuxtLink><NuxtLink :to="local('blog')">{{tr('المدونة','Blog')}}</NuxtLink><NuxtLink :to="other">{{locale==='ar'?'English':'العربية'}}</NuxtLink></nav><div class="auth-links"><NuxtLink v-if="auth.user.value" class="btn btn-sm" :to="local('app')">{{tr('حسابي','My account')}}</NuxtLink><template v-else><NuxtLink class="btn btn-sm btn-outline" :to="local('login')">{{tr('تسجيل الدخول','Log in')}}</NuxtLink><NuxtLink class="btn btn-sm" :to="startUrl" :external="startUrl.startsWith('http')">{{tr('حساب جديد','Sign up')}}</NuxtLink></template></div></header></template>
export default defineNuxtRouteMiddleware(async to => {
  if (import.meta.server) return;
  const session = await useAuth().session().catch(() => null);
  if (session) return navigateTo((to.path.startsWith('/en') ? '/en' : '/ar') + '/app');
});

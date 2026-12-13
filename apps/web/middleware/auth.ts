/** Member pages need a session. They are client-rendered, so this runs in the browser. */
export default defineNuxtRouteMiddleware(async to => {
  if (import.meta.server) return;
  const session = await useAuth().session().catch(() => null);
  if (!session) return navigateTo({ path: (to.path.startsWith('/en') ? '/en' : '/ar') + '/login', query: { next: to.fullPath } });
});

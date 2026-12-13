export type Locale = 'ar' | 'en';
export function useSakan() {
  const route = useRoute();
  const config = useRuntimeConfig();
  const locale = computed<Locale>(() => route.path.startsWith('/en') ? 'en' : 'ar');
  const root = computed(() => locale.value === 'ar' ? '/ar' : '/en');
  const absolute = (path: string) => new URL(path, config.public.siteUrl as string).toString();
  const local = (path = '') => root.value + (path ? '/' + path.replace(/^\//, '') : '');
  const tr = (ar:string,en:string) => locale.value==='ar'?ar:en;
  // A separately hosted web app when configured, otherwise sign-up on this site.
  const startUrl = computed(() => (config.public.webAppUrl as string) || local('signup'));
  const seo = (title:string,description:string, opts:{image?:string;type?:string;noindex?:boolean}={}) => {
    const current = absolute(route.path);
    const translatedPath = route.path.replace(/^\/(ar|en)/,locale.value==='ar'?'/en':'/ar');
    useSeoMeta({
      title: title + ' | ' + tr('سَكَن','SAKAN'), description,
      ogTitle: title, ogDescription: description, ogType: opts.type==='article'?'article':'website',
      ogUrl: current, ogLocale:locale.value==='ar'?'ar_JO':'en_US',
      twitterCard:'summary_large_image',
      robots:opts.noindex?'noindex,nofollow':'index,follow',
      ...(opts.image ? {ogImage:absolute(opts.image),twitterImage:absolute(opts.image)} : {})
    });
    useHead({
      htmlAttrs:{lang:locale.value,dir:locale.value==='ar'?'rtl':'ltr'},
      link:[
        {rel:'canonical',href:current},
        {rel:'alternate',hreflang:'ar',href:absolute(locale.value==='ar'?route.path:translatedPath)},
        {rel:'alternate',hreflang:'en',href:absolute(locale.value==='en'?route.path:translatedPath)},
        {rel:'alternate',hreflang:'x-default',href:absolute(route.path.replace(/^\/(ar|en)/,'/ar'))}
      ]
    });
  };
  return {locale,root,local,tr,seo,absolute,startUrl};
}

export default defineNuxtConfig({
  ssr: true,
  devtools: { enabled: false },
  css: ['~/assets/main.css', '~/assets/app.css'],
  // Member pages use the browser's session, so they are rendered client-side.
  routeRules: { '/ar/app/**': { ssr: false }, '/en/app/**': { ssr: false } },
  runtimeConfig: {
    public: {
      siteUrl: process.env.NUXT_PUBLIC_SITE_URL || 'http://localhost:3002',
      apiUrl: process.env.NUXT_PUBLIC_API_URL || 'http://localhost:3000',
      // Supabase Auth (publishable key only) for sign up and log in.
      supabaseUrl: process.env.NUXT_PUBLIC_SUPABASE_URL || '',
      supabaseKey: process.env.NUXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '',
      registerUrl: process.env.NUXT_PUBLIC_REGISTER_URL || '',
      // Hosted Flutter web app (sign up, log in, discover, chat). When set, "Get started" opens it.
      webAppUrl: process.env.NUXT_PUBLIC_WEB_APP_URL || ''
    }
  },
  app: { head: { htmlAttrs: { lang: 'ar', dir: 'rtl' }, link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' },
    { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Cairo:wght@400;500;600;700;800&family=Inter:wght@400;500;700&display=swap' }
  ] } }
});

export default defineNuxtConfig({
  devtools: { enabled: false },
  runtimeConfig: {
    public: {
      apiUrl: '',
      supabaseUrl: '',
      supabasePublishableKey: ''
    }
  },
  app: { head: { title: 'سَكَن | SAKAN Admin', meta: [{ name: 'description', content: 'SAKAN staff dashboard for safe marriage discovery and operations.' }] } }
});

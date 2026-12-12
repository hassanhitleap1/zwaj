export default defineNuxtConfig({
  devtools: { enabled: false },
  runtimeConfig: {
    public: {
      apiUrl: '',
      supabaseUrl: '',
      supabasePublishableKey: ''
    }
  },
  app: { head: { title: 'زواج | Zwaj Operations', meta: [{ name: 'description', content: 'Zwaj staff dashboard; serious marriage discovery.' }] } }
});

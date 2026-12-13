# SAKAN public website

Nuxt 3 website for SAKAN: SSR public pages plus a client-rendered member area with the same features as the mobile app.

Member routes (`/ar` or `/en`): `/login`, `/signup`, `/app` (discover), `/app/likes`, `/app/chats`, `/app/account` and its screens (profile, preferences, photo, verification, plans, wallet, earnings, picks, notifications).

Sign-in uses Supabase Auth: set `NUXT_PUBLIC_SUPABASE_URL` and `NUXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (never the service_role key), add this site to the API's `CORS_ORIGINS`, and add the site to Supabase's redirect URLs for confirmation emails. Chat refreshes by polling. For card payments the admin return URL is `https://<site>/ar/app/wallet`.

## Run
```bash
cd apps/web
cp .env.example .env
npm install
npm run dev
```
Set `NUXT_PUBLIC_SITE_URL` to your actual public origin before launch (e.g., https://your-domain.example); the example is intentionally non-production. Set `NUXT_PUBLIC_API_URL` to the NestJS API origin.

Run `npm run migrate` in `apps/api` before starting the API. Editorial content is draft by default. Do not launch or index provisional legal pages before legal review.

Routes: `/ar`, `/en`, `/{locale}/blog`, `/{locale}/blog/{slug}`, plus informational pages.

SEO: SSR, localized canonical/hreflang, OpenGraph, JSON-LD Organization and BlogPosting, dynamic sitemap, robots.txt. AI answer optimization relies on useful factual reviewed content, not a special AI meta tag.

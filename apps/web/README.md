# SAKAN public website

Nuxt 3 SSR public website for SAKAN. Does not handle private users or auth tokens.

## Run
```bash
cd apps/web
cp .env.example .env
npm install
npm run dev
```
Set `NUXT_PUBLIC_SITE_URL` to your actual public origin before launch (e.g., https://your-domain.example); the example is intentionally non-production. Set `NUXT_PUBLIC_API_URL` to the NestJS API origin.

Run Supabase migrations before starting the blog API. Editorial content is draft by default. Do not launch or index provisional legal pages before legal review.

Routes: `/ar`, `/en`, `/{locale}/blog`, `/{locale}/blog/{slug}`, plus informational pages.

SEO: SSR, localized canonical/hreflang, OpenGraph, JSON-LD Organization and BlogPosting, dynamic sitemap, robots.txt. AI answer optimization relies on useful factual reviewed content, not a special AI meta tag.

# SAKAN SEO & Editorial Handbook

## Architecture
- Public `apps/web`: Nuxt 3 SSR, no logged-in private profiles.
- Editorial data: Supabase/PostgreSQL public schema, strict RLS with no client grants.
- NestJS public read endpoints return **only** approved and published content.
- Multilingual content is explicit; no fake automated translation. The CMS must record author and reviewer before approval.

## Discoverability
- Canonical and locale alternate URLs, readable text, descriptive page titles.
- `robots.txt` and `sitemap.xml` use `NUXT_PUBLIC_SITE_URL`. Configure to real origin in production.
- Sitemap lists published articles, never draft content.
- Organization and BlogPosting structured data represent visible content only.
- No FAQ rich result promise: Google retired FAQ rich result support in 2026.
- No special schema guarantees AI Overviews or AI assistant citations.

## Editorial workflow
1. Seed topic assignments as drafts, not fabricated articles.
2. Research original content using verified official and peer-reviewed sources. Record URLs + accessed/reviewed date.
3. Explain geographic applicability and avoid unreviewed legal statements.
4. Human editor verifies facts, localization, references, author byline and originality.
5. Approve and publish; then sitemap exposes the page.
6. Recheck factual and government-related articles periodically.

## Launch blockers
- Legal approval of privacy and terms; public noindex drafts intentionally remain provisional.
- Actual domain and email/support details.
- Store registration URL and mobile app store listings (not invented).
- Live API and database deployment/migrations.
- Build/lint/runtime validation in a Node runtime; connector writes alone do not run tests.
- Full editorial CMS CRUD and completed bilingual substantive 200 articles are NOT yet implemented.

## References
- https://developers.google.com/search/docs/fundamentals/ai-optimization-guide
- https://developers.google.com/search/docs/fundamentals/using-gen-ai-content/
- https://developers.google.com/search/docs/appearance/structured-data/article

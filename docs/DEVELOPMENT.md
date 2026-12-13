# Development and deployment

## Database: MySQL
The API and the notification worker use MySQL/MariaDB through `mysql2`. Schema: `database/mysql/migrations`, applied with `npm run migrate` in `apps/api`. Logic that lived in PostgreSQL functions and triggers is now in `src/notify.ts`, `src/coins.ts` and `src/reminders.ts`; only small guard triggers remain (adult age, append-only ledgers). `supabase/migrations` is the previous PostgreSQL schema and is no longer applied; the PostgreSQL, RLS, Realtime and Storage notes below describe that setup. Supabase is still used for Auth only.

First admin, after that account has signed in once: `insert into admins(user_id) values('ADMIN_AUTH_UUID');`

## Architecture
Flutter -> Supabase Auth (access/refresh session) -> bearer JWT -> NestJS/Fastify API -> Drizzle/postgres-js -> Supabase PostgreSQL. For chat updates Flutter subscribes to Supabase Realtime Postgres Changes; authenticated clients can SELECT only message rows authorized by the RLS policy. All writes and business logic go through API. There is one database, not MongoDB or a second PostgreSQL service.

### API endpoints
Prefix: `/api/v1`. Send `Authorization: Bearer <Supabase access token>` except health.

| Method | Path | What |
|---|---|---|
| GET | /health | Liveness |
| GET / PUT | /profiles/me | Profile/onboarding |
| POST | /profiles/photo-visibility | Private or mutual-match-only avatar access |
| PUT | /profiles/preferences | Age/country filters |
| GET | /discovery/recommendations?limit=10 | Reciprocal discovery |
| GET / POST | /discovery/likes | Interest count or send actual interest |
| POST | /discovery/boost | Consume member boost |
| GET | /chat/conversations | Existing matches |
| GET / POST | /chat/conversations/:id/messages | History or idempotent send |
| POST | /chat/conversations/:id/read | Mark as read |
| GET | /subscriptions/plans?country=JO | Region plan prices |
| GET | /subscriptions/me | Entitlements and requests |
| POST | /subscriptions/requests | Request, not a charge |
| POST | /subscriptions/requests/cancel | Cancel pending request |
| POST | /trust/block | Block profile |
| POST | /trust/report | Report profile |
| GET / POST | /trust/verification | Status/request review |
| GET | /trust/notifications | Real in-app notifications |
| POST | /trust/notifications/read | Mark notification read |
| GET | /admin/dashboard | Admin-only KPIs |
| GET | /admin/reviews | Admin-only review queues |
| POST | /admin/verification/review | Admin decision |
| POST | /admin/subscription/review | Verified external payment or rejection |
| POST | /admin/report/review | Resolve/dismiss/suspend |

Example send body: `{"content":"Hello","clientMessageId":"11111111-1111-4111-8111-111111111111"}`. Retry the same clientMessageId after uncertain delivery. History sorted newest first; use both `before` (ISO timestamp with offset) and `beforeId` (last message UUID) for older pages. On reconnect re-fetch recent history; merge by id.

### Private photos
The separate private Storage bucket limits size to 5 MiB and MIME type to JPEG. Its RLS permits upload at the authenticated owner's exact path, and reads only by the owner or mutual matches when the owner explicitly enabled sharing. Flutter normalizes photos and strips EXIF by re-encoding. Existing downloaded images cannot be revoked remotely. Before launch, add server-side byte/type validation and photo moderation; avoid treating client-side sanitation as a security boundary.

### Admin UI
The Nuxt dashboard uses a normal Supabase JWT and every administrative action is authorized by the API. It shows database-backed numbers grouped by currency, not fabricated metrics. Follow the root README for setup. Keep admin accounts separate and require stronger authentication before production.

### Hosted Supabase
Create a project, use Supabase CLI `supabase link --project-ref YOUR_PROJECT_REF` and `supabase db push` after reviewing the migration. Use the project URL and public publishable/anon key in Flutter and the API. Set `DATABASE_URL` to a secure database connection; `DATABASE_SSL=true` for hosted use. Do not place database passwords or service-role keys in the client. The server DB role needs access to application tables; in production provision a dedicated least-privilege role, restrict access by network and rotate credentials. Supabase Auth is the JWT issuer; NestJS uses Auth getUser to validate tokens (server-side remote verification). Do not trust JWT claims obtained by decoding without verification.

First admin: create a real verified Supabase Auth account; from the project SQL editor, using its exact UUID:
```sql
insert into public.admins(user_id) values ('ADMIN_AUTH_UUID');
```
Only a trusted operator can assign admins. Approve verification after independently reviewing identity/age; do not request identity papers in chat. Approve subscription only after matching externally verified payment amount, currency and reference. No automatic recurring payments are enabled.

### Hostinger VPS
Use Linux VPS, not shared hosting. Install Docker or Node.js 22+; build API image from apps/api. Run privately, terminate TLS at Nginx, and configure CORS_ORIGINS only for the expected web domains if adding a web frontend. Keep environment secrets outside Git. Configure firewall, TLS, health checks, restart policy, monitoring, DB backup and restore. Do not expose Postgres to the public internet.

### Pre-production gates
- Two real test accounts: sign-up, confirmation, match, messages on both devices, reconnect, paging, reports, block, suspended-account rejection.
- Test Auth and RLS using real Supabase project, not just PGlite.
- Provider checkout, signed webhooks, payment reconciliation/refunds and entitlement rules.
- Age and identity review workflow, consent/privacy terms, data deletion/export, support/moderation coverage.
- Limit sensitive logs, run load/security testing and check App Store/Google Play billing and dating-category requirements before release.

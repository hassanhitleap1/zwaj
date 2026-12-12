# زواج | Zwaj

Arabic-first, bilingual marriage platform for adults seeking serious relationships.
**Stack:** Node.js + NestJS + Fastify + Supabase PostgreSQL/Auth (JWT)/Realtime + Drizzle ORM + Flutter.

## What works in the initial MVP

- Email/password sign-up, email confirmation and Supabase JWT authentication.
- Adult-only profile, private date of birth, geographic and age preferences.
- Reciprocal recommendation filters, explainable ranking, real interests and mutual matches.
- One-to-one real-time text chat, cursor pagination, idempotent sends, read receipts and unread counts.
- Free/Premium/Gold regional plans (JO/SA/AE), daily interest limits, paid like reveal and boost quotas.
- Subscription requests and audited staff approval after independently verified payment. **No payment gateway or automatic charge/renewal is configured.**
- Verification requests and staff review, blocking, reporting, suspension, in-app notifications.
- Admin API with operational KPIs and pending review lists.
- Arabic/English Flutter app, responsive Material 3 UI, Android/iOS scaffolding.
- Private avatar storage, opt-in sharing with mutual matches, metadata stripping in the Flutter upload path.
- Bilingual Nuxt staff dashboard for actual metrics and audited reviews.
- Supabase migrations, restricted database access, RLS for live message reads, automated backend tests.

Product design and operational rollout: [docs/PRODUCT.md](docs/PRODUCT.md).
API and deployment: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Local development

Prerequisites: Node.js 22+, Flutter stable, Docker and Supabase CLI. From the repository root:

```bash
supabase start
supabase db reset # local development only
supabase status
cd apps/api
cp .env.example .env
# Set SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, DATABASE_URL from your project.
npm ci
npm run dev
```

In another terminal:

```bash
cd apps/mobile
flutter pub get
flutter run \
  --dart-define=API_URL=http://10.0.2.2:3000 \
  --dart-define=SUPABASE_URL=http://10.0.2.2:54321 \
  --dart-define=SUPABASE_PUBLISHABLE_KEY=YOUR_LOCAL_PUBLISHABLE_KEY
```

Android emulator uses `10.0.2.2` to reach the host; use your dev-machine LAN IP on a physical device or HTTPS endpoints for a hosted Supabase project/VPS. iOS requires macOS/Xcode.

## Admin dashboard
```bash
cd apps/admin
cp .env.example .env
# Fill URL/public key; add http://localhost:3001 to the API CORS_ORIGINS.
npm ci
npm run dev
```
Sign in using an explicitly authorized admin account (see development guide).
## Tests

```bash
cd apps/api && npm ci && npm test
cd ../mobile && flutter pub get && flutter analyze && flutter test
```

Backend tests execute SQL migrations in PGlite and cover profile creation, adult validation, recommendations, matches, message idempotency, RLS, blocking, subscription entitlement and moderation, including private photo access. PGlite is a local PostgreSQL-compatible integration test, not a full hosted Supabase Realtime or payment test.

## Release status

Development MVP, not a production launch. Configure Supabase, verify live multi-device chat, integrate a payment provider / app-store billing, implement privacy policy, age/identity review, account deletion and support procedures, backups and monitoring before accepting real customer payments. No real user data, secrets or fabricated profiles are committed.

# SAKAN Advanced Phase 1 — Push Delivery & Safety Hardening

Feature branch: `feature/sakan-advanced-foundation`.

## What changed
- Firebase Cloud Messaging **HTTP v1** standalone Node.js worker with Google service-account OAuth2.
- Worker claims PostgreSQL outbox events with `SKIP LOCKED`, retries with bounded backoff, and recovers stale claims.
- Per-device delivery ledger prevents repeated sends after a successful *recorded* provider acceptance; a crash between provider acceptance and database write can still duplicate a push.
- User notification preferences and quiet-hours enforcement, with a privacy-safe generic message body (no user names or chat content).
- Message/match pushes check conversation access, blocks, visibility, and suspensions at send time.
- Unregistered device tokens are revoked; provider/network errors are not logged verbatim.
- Security fix: prevent a push token already registered to user A from being claimed by user B.
- Unit and integration tests for quiet-hours, retry bounds, ownership, preference validation and outbox persistence.

## Configuration
Do not use a Firebase service-account JSON previously shared in a chat or committed to version control. Rotate it using Google Cloud IAM and store fresh credentials in the host's secret manager or secure runtime volume.

Server-only env:
```text
GOOGLE_APPLICATION_CREDENTIALS=/secure/path/to/rotated-service-account.json
DATABASE_URL=postgresql://...
DATABASE_SSL=true
```
The Firebase service account must have permission to send messages for the correct Firebase project; the Cloud Messaging API must be enabled.

## Startup
1. Apply existing migrations through `202612120004_notifications_performance.sql`.
2. Apply `202612120005_advanced_delivery.sql` to **staging** first.
3. `cd apps/api && npm ci && npm test`.
4. Start API: `npm start` after `npm run build`.
5. Start a **separate background worker**: `npm run worker:notifications`.
6. Register a real FCM token via authenticated `POST /api/v1/notification-settings/devices`, and generate an actual message/match event.
7. Inspect outbox/delivery tables and verify on real Android/iOS test devices.

## Delivery semantics
`outbox.status='delivered'` means FCM has accepted deliveries to eligible devices, **not** that an OS displayed the notification. Unknown kinds are skipped. Quiet hours defer polling until later; marketing is never sent by this worker. A 6-attempt retry cap applies to provider/network failures; failed jobs remain in PostgreSQL for manual triage.

This is an initial worker, not yet a horizontally scalable notification platform. It deliberately lacks dead-letter reprocessing UI, marketing pushes, sophisticated grouping, rate limits, and FCM delivery analytics.

## Current integration blockers
- Flutter Firebase initialization, APNs upload, permission prompts, FCM token refresh, and notification-deep-link UI.
- Full crash/analytics instrumentation, Redis cache, moderation workflow and mobile purchase validation.
- Full Google Play and App Store safety/privacy policy review, account deletion, and testing.
- Environment-dependent builds/integration tests must pass before enabling a worker.
- Never publish or deploy a Firebase private key.

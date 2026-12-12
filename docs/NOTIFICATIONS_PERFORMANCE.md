# SAKAN Notification & Query Performance Foundation

## Implemented in this feature branch
- `notification-settings` authenticated endpoints for device registration, revocation, notification preferences, inbox and unread count.
- Private PostgreSQL tables: `user_devices`, `notification_preferences`, `notification_outbox`.
- Postgres AFTER INSERT trigger ensures each persisted notification also creates one outbox event **in the same DB transaction**; duplicate event records blocked by unique `notification_id`.
- Unread notification partial index, active device index and pending outbox index.
- Conversation listing fetches latest message once through a LATERAL join and reads receipt once rather than repeatedly loading latest message.
- New PGlite tests for preferences, device ownership, outbox atomicity, unread count.

## API routes (JWT required)
- `POST /api/v1/notification-settings/devices`: `{platform:"android"|"ios",token,deviceLabel?,appVersion?}`
- `GET /api/v1/notification-settings/devices`: returns only caller's devices (no token values).
- `DELETE /api/v1/notification-settings/devices/:id`: revokes one of caller's devices.
- `GET /api/v1/notification-settings/preferences`
- `PUT /api/v1/notification-settings/preferences`: full payload, booleans for messages/matches/likes/verification/subscriptions/marketing/showPrivatePreview, nullable quietHoursStart and quietHoursEnd in HH:mm, timezone.
- `GET /api/v1/notification-settings/inbox?limit=30`
- `GET /api/v1/notification-settings/unread-count`
- `POST /api/v1/notification-settings/inbox/:id/read`

## Setup & verification
Apply `supabase/migrations/202612120004_notifications_performance.sql` **after** the original core migration (and existing editorial migrations, if applicable). Start in a local or staging DB, not production.

```bash
cd apps/api
npm ci
npm test
```

The schema is isolated from existing profile and conversation structure. It does **not** require Redis or FCM keys to store events.

## Known gaps / next priority
- Notification outbox dispatch worker, reliable retry and FCM/APNs integration are NOT implemented. Outbox events remain pending until worker is deployed.
- Flutter FCM initialization, deep links, permission prompts and notification preferences UI need implementation.
- Validate application-specific timezone values and ensure database retention/privacy policy.
- Multi-instance Redis rate limits, query load tests and cache invalidation require additional work.
- Reviewer approval, Firebase/APNs credentials and store disclosures are external setup steps.
- Connection pooling must be evaluated against deployment capacity; do not increase pool size blindly.

Push tokens and chat content are sensitive. Never log either. No automatic store compliance or production performance improvement is claimed without tests and review.

# Zwaj product brief | وثيقة المنتج

## Positioning
تعارف جاد بهدف الزواج للبالغين، عربي/إنجليزي، خصوصية واحترام. Start in Jordan with localized plans for Saudi Arabia and the UAE; do not pretend that users or interest exist before they do.

## Experience
- Onboarding: real authentication, 18+ date of birth, display name, country/city, gender, goals and interests; partner preferences.
- Discover: reciprocal age and country filters, no blocked, hidden or suspended accounts. Score = 60 when hard filters pass, +15 same country, +10 same city, +5 per shared interest capped at 15. It is an explainable recommendation heuristic, **not a scientifically validated probability of successful marriage**. An active paid boost moves an otherwise eligible profile up.
- Likes: real count free, identity reveal on paid plans; meaningful free match and chat for all.
- Chat: only after mutual interest, verified JWT, membership and block checks. Realtime INSERT, history pagination, client idempotency, read receipt. No anonymous or unsolicited direct messages.
- Account: hide from discovery and chat, edit profile, preference filters, private avatar upload and explicit match-only sharing, manual verification request, membership, boost, sign out.
- Trust: report and block are free for everyone. Staff reviews independently verify identity; never sell a badge or claim verification before review.

## Monetization (experimental prices)
| Plan | JO/month (JOD) | SA/month (SAR) | AE/month (AED) | Daily likes | Reveal likes | Monthly 30 min boosts |
|---|---:|---:|---:|---:|---|---:|
| Free | 0 | 0 | 0 | 10 | No | 0 |
| Premium | 4.99 | 29 | 29 | 50 | Yes | 1 |
| Gold | 9.99 | 59 | 59 | 100 | Yes | 4 |

30-day manually approved membership. No payment is taken by the development app. Prices are assumptions to test, not established market facts. Real subscriptions require an approved provider and platform-specific billing compliance; never represent a request as a payment or grant access from the user's claim.

## Growth and KPIs
Track actual activated profiles, time to first match, mutual-match rate, reply rate, retention, reports, paid conversion and net revenue. Start in a concentrated market; test privacy-oriented creative and genuine success stories with consent. Send event-driven notifications with user controls; no fabricated excitement or false scarcity.
Financial example (assumption, not forecast): 10,000 monthly active users x 5% paid x 6 JOD = 3,000 JOD gross monthly subscriptions before fees, taxes, support, infrastructure and marketing.

## Roadmap
1. Foundation: auth, profile, recommendations, real chat, basic trust workflow, subscriptions/entitlements.
2. Production readiness: verified payment gateway and app-store purchase validation, production photo moderation and identity verification, abuse/rate control, deletion/export, push notifications, legal/privacy review, observability and backup/restore drill.
3. Growth: deeper admin analytics/attribution, optional private Presence/Broadcast typing, family mode with both users' consent, compatibility questionnaire, paid concierge, search and localization.
4. Scale only on measured bottlenecks: Redis shared throttling and BullMQ, optimized queries/indexes, Realtime Broadcast or dedicated gateway, worker separation.

Do not implement private photo discovery, contacts, location precision, fabricated profiles or automated "compatibility" judgments without explicit consent and a threat model.

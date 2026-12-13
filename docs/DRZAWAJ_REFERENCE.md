# SAKAN original matrimonial redesign — source notes

## Reference
Studied the public pages of https://www.drzawaj.org/ on 2026-12-13:
- Registration: display name, email, phone, password, gender, age, height, weight, hijab, religion, profession, nationality, residence, city, marital status, education, marriage arrangement, polygamy preference.
- Public help pages: premium messaging, a compatibility questionnaire, optional advisor-facilitated online meeting.
- An older publicly indexed promotional image used plum/purple and pink. The live homepage returned a verification screen, so **current exact CSS hex values could not be verified**.

## Deliberate differences
- Original SAKAN plum/rose palette and UI, not reproducing logos, exact artwork, wording or testimonials.
- Existing Supabase email/password onboarding maintained. No new phone number collection without verification, retention and consent flows.
- Optional matrimonial fields stored only in the member's profile, not exposed in discovery or public SSR pages.
- No copying of copyrighted 108-question test. No extraction of private member data, images, names or contact details.
- Messaging remains free after mutual match according to SAKAN's current business model; pricing is not cloned.
- Facilitated meetings and deeper assessments are shown as planned concepts, not fake enabled features.

## Implemented
- `database/mysql/migrations/009_matrimonial_profile.sql`
- NestJS profile validation and persistence.
- Web and Flutter profile editing for optional detailed profile data.
- Public landing-page feature narrative and responsive visual refresh.
- Extended core test coverage for new fields and avoiding exposure in discovery.

## Staging validation
1. Back up the database and apply migrations through 009 using the project's migration runner.
2. Verify API compile and tests with MySQL/MariaDB.
3. Verify web build and Flutter analyzer/tests.
4. Verify existing accounts keep their fields if they do not supply the new fields (currently legacy clients might clear new values on profile updates, so deploy updated clients together or adapt PATCH semantics before production).
5. Confirm sensitive-field access policy and user-consent requirements with legal review.
No production deploy, data scrape, or new paid services were performed.

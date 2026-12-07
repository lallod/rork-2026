# KurdLove Supabase Production Migration Status

Last verified: 2026-08-05

## Verdict

The technical Supabase migration to project `eauapgyhgzzasibwfxpp` is complete and verified. The app and admin launch path is Supabase-only. Cloudflare R2 is not used.

KurdLove is not yet ready for public App Store or Google Play launch. The remaining blockers are real-user launch data, public production URLs, payment/push provider setup, store accounts, and physical-device QA. These must not be replaced with fake public activity.

## Completed

- Applied all 117 local database migrations to the new Supabase project.
- Deployed 19 Edge Functions and verified the three retired synthetic creation/upload endpoints return HTTP 410.
- Configured required email confirmation, an 8-character password minimum, native `kurdlove://` redirects, and local development redirects.
- Added password recovery request, deep-link session completion, and password update flow in the Expo app.
- Created one private active super-admin and ten private incomplete QA accounts.
- Accepted ten beta invitations without exposing account passwords in the repository.
- Bootstrapped production master data: service, event, question, report, safety, membership, settings-policy, and profile option data.
- Created eight private Storage buckets with a 10 MB per-file limit.
- Imported 280 reviewed realistic hosted photo URLs grouped into 70 complete four-photo identities. Supabase stores URL metadata only, not duplicate image files.
- Removed the retired 361-file stylized image pool, its public route, manifest, generators, and package scripts.
- Removed the unused Cloudflare R2/media-gateway workspace and all active R2 runtime configuration.
- Kept synthetic profile creation disabled in production. The new project contains zero synthetic profiles.
- Added direct read-only target database auditing so launch reports do not depend on a temporary Supabase CLI token.
- Fixed stale `.next-admin-live` and `.next-admin-smoke` TypeScript paths and added a smoke mode that can reuse a verified production build.

## Live Supabase State

- Database size: 24,693,907 bytes, approximately 23.55 MiB.
- Storage: 0 objects and 0 bytes.
- Auth users: 11.
- Profiles: 11 total, 10 incomplete QA members and 1 active super-admin.
- Synthetic profiles: 0.
- Hosted realistic photo rows: 280, all `available`, grouped into 70 complete identities.
- Storage buckets: 8, all private.
- Tables without RLS: only PostGIS system table `spatial_ref_sys`.
- Anonymous profile reads are blocked.
- QA and super-admin profiles remain private with `profile_visibility=none`.
- Admin master-data mutation and audit logging are verified.

The previous project `wufxbhlxtocleksbvvho` remains paused/restricted and unchanged. Its old profile/content rows cannot be exported while Supabase keeps it restricted. Do not delete that project until a paid recovery/export decision has been made.

## Verification Evidence

- `pnpm app:check`: passed, including scripts, routes, config, secrets, network boundaries, runtime checks, admin guard, Supabase architecture, web production build, TypeScript, and Expo lint.
- `pnpm admin:smoke`: passed against the verified admin production build.
- `pnpm rork:web:route-smoke`: passed at 390 x 844 with no horizontal overflow, console errors, or page errors.
- `pnpm rork:web:interaction-smoke`: passed for signed-out auth validation and mobile operator-route boundaries.
- Direct Supabase auth/RLS smoke: passed.
- Direct Supabase admin/Edge smoke: passed.
- Native readiness, native assets, store release boundary, release housekeeping, and realistic photo-pool readiness: passed.
- All 280 hosted realistic photo URLs have passed their respective reachability checks.

The signed-out browser smoke deliberately skips authenticated feed, chat, dating, event, service, moderation, and settings mutations. Those workflows require the real QA round below.

## Real-Data Blockers

The current launch report has 22 unmet real-data requirements. Ten beta invitations exist, so invites are no longer a blocker.

- 0/10 launch-ready real profiles.
- 0/10 approved real profile photos.
- No real dating action, mutual match, conversation, message, or pending message request.
- No approved posts, comments, reactions, active story, question, or answer.
- No upcoming event or RSVP.
- No approved service provider, service, live listing, contact request, or review.
- No real notification and no enabled physical push device.

The authoritative detailed list is `docs/latest-launch-data-report.md`.

## External Launch Blockers

- Choose public app, admin, privacy, terms, support, and account-deletion URLs; then replace the Supabase localhost Site URL.
- Configure RevenueCat iOS/Android keys, products, entitlements, webhook authorization, restore purchases, receipts, refunds, and store sandbox tests. Payments remain intentionally disabled until this is complete.
- Configure Google OAuth client IDs only if Google sign-in will launch. The button remains safely unavailable without them.
- Configure Expo push credentials/token as needed and register at least one physical iOS/Android device.
- Complete Apple Developer/App Store Connect and Google Play Console identities, agreements, tax, banking, privacy declarations, age rating, screenshots, and review notes.
- Supply final legal company identity and public policy/support content.
- Produce signed iOS and Android preview builds and complete the ten-person physical-device QA round.

## Synthetic Pool Capacity Note

The current 70 identities x 4 photos pool is complete and provides 68,000 gender-aware profile-photo assignments under the configured reuse limits. It is not a substitute for real launch users.

The pool now has enough aggregate capacity for the unavailable historical target of 6,900 synthetic profiles, but creation remains disabled. Capacity alone is not permission to create public synthetic users or activity; any future QA import must remain hidden, audited, reversible, and excluded from real-user metrics.

## Required Next Sequence

1. Have the ten real testers sign in, complete onboarding, upload their own photos, and receive admin approval.
2. Run the assigned dating, chat, community, Q&A, event, service, notification, safety, and moderation scenarios on physical devices.
3. Re-run the launch data report until all 22 requirements pass.
4. Configure public URLs, payment, push, and store credentials.
5. Build iOS and Android release candidates, complete device regression tests, and resolve every blocker.
6. Submit to TestFlight and Google Play internal testing before public store review.

No public synthetic activity should be created to make the application appear populated.

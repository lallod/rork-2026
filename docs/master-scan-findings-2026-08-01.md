# KurdLove master scan findings

Date: 2026-08-01

## Post-scan remediation

### 2026-08-02

- Git baseline committed and pushed to `designfinish/main` as `3d20f7cd`.
- EAS `preview` and `production` now use project `eauapgyhgzzasibwfxpp` and the matching anon key.
- `pnpm eas:production-environment-scan` passes for both environments.
- Closed-beta Auth remediation now keeps both EAS environments invite-only, requires separate public-signup approval, uses a 12-character new-password policy, and resumes email-confirmed registrations without losing profile, invite, or versioned consent state.
- Live migration `202608020002` installs the Before User Created invite hook function and idempotent invite acceptance. The function passes valid/invalid transactional probes; hosted hook activation, CAPTCHA, custom SMTP, password minimum, and rate limits remain unverified while the Management API credential returns 401.
- `process-account-deletions` remains undeployed because the stored Supabase management token returns 401 and the CLI cannot complete its browser login in the non-interactive session. No security boundary was bypassed.

## Final scan state

- 50 independent non-destructive stages completed.
- 44 passed.
- 6 returned real findings.
- 0 ended as scanner errors, blocked stages, or timeouts.
- Every stage retained its own log under `tmp/master-scan/2026-08-01T20-58-24-145Z`.
- The disposable two-user live lifecycle was proven in the preceding production scan and cleaned up; it was not repeated by the default non-destructive runner.

## Scan stoppages repaired

### Admin authentication scan

The scan originally timed out after sign-in. Improved diagnostics exposed `permission denied for table profiles`: the security hardening correctly removed private profile columns from ordinary authenticated clients, but admin still read `email` and `birthday` directly.

Fixed by migration `202608010002_admin_profile_read_boundary.sql` and by routing admin profile reads through the `admin_profiles` security-definer function. The function rejects non-admins. The migration is applied live. The authenticated browser scan now passes all 20 sections on desktop and mobile with no page errors, console errors, failed responses, or document-level horizontal overflow.

### Synthetic strict scan

The scan originally depended on a stale Supabase CLI management login and could not prove remote deployment state. It now signs in with the scoped local admin credential and directly verifies that all three disabled production endpoints return HTTP 410. The strict check passes without creating data.

## Six automated findings

### 1. Active app accessibility

- 69 routes scanned; 67 affected.
- 140 serious/critical route-rule findings.
- 423 color-contrast nodes.
- 312 missing required ARIA-parent relationships.
- 185 missing required ARIA attributes.
- 9 images without alternative text.
- 6 unnamed progress bars.
- 3 nested interactive controls.
- 1 scrollable region without keyboard access.

### 2. Admin accessibility

- 20 of 20 sections affected.
- 76 color-contrast nodes.
- 2 prohibited ARIA attributes, in Action Center and Launch Center.
- Functional rendering, network behavior, and desktop/mobile overflow checks pass.

### 3. Root production dependencies

- 18 advisories: 1 critical, 9 high, 7 moderate, 1 low.
- Critical: legacy `websocket-driver` below 0.7.5.
- Active admin: Next 15.5.18 is below the fixed 15.5.21 line.
- Active image tooling: sharp 0.34.5 is below 0.35.0.
- Other affected packages: brace-expansion, js-yaml, postcss, shell-quote, protobufjs, and body-parser.
- The active Expo production audit itself is clean; legacy/root packages produce part of the whole-monorepo result.

### 4. Production launch data

- 10 real profiles remain incomplete.
- 0 real active launch-ready profiles.
- 0 approved real profile photos.
- 0 dating actions, matches, conversations, messages, or pending message requests.
- 0 approved posts, comments, post reactions, active stories, questions, or answers.
- 0 upcoming events or RSVPs.
- 0 approved service providers, services, live listings, contacts, or reviews.
- 0 notifications and 0 enabled native push devices.
- Integrity checks found no synthetic public leaks, unsafe content flags, unavailable-owner activity, or orphan launch rows.

### 5. Edge deployment

- 19 of 20 local Edge Functions are deployed.
- `process-account-deletions` returns 404.
- Final auth-user and storage deletion is therefore not operational even though the in-app request and durable deletion queue pass.
- The worker schedule and production secret names remain externally unverified.

### 6. EAS environment drift (resolved 2026-08-02)

- Preview and production previously contained remote Supabase project ref `wufxbhlxtocleksbvvho` and mismatched anon keys.
- Both environments now resolve to current project `eauapgyhgzzasibwfxpp` with matching anon keys.
- The dedicated EAS environment scan passes. A new native artifact is still required to prove the corrected build-time environment on devices.

## Other confirmed release blockers

1. No current TestFlight or Play internal artifact exists from the present code; known builds are from older commit `ec8c5ea1`.
2. Admin role boundaries and the new TOTP enrollment/challenge UI pass local build checks, but the real super-admin session remains AAL1; public admin hosting, real enrollment, recovery, AAL2 database/Edge enforcement, and a second super admin remain unproven.
3. Versioned legal consent is implemented and deployed for terms, privacy, community, safety, and sensitive profile data. Final reviewed policy copy and public store-facing policy URLs are still required.
4. Paid memberships/listings are not proven end to end through Apple/Google billing, receipts, restore, refunds, entitlements, reconciliation, and admin finance operations.
5. Public signup reached HTTP 429 during lifecycle proof; production SMTP, CAPTCHA, rate policy, abuse throttles, quotas, and alerts are not proven.
6. Realtime publication contains no app tables; chat, matches, notifications, comments, and moderation currently depend on refetch behavior.
7. Push queue logic passes, but native token acquisition, APNs/FCM/Expo credentials, delivery receipts, retries, invalid-token cleanup, and physical delivery are not proven.
8. Privacy-redacted monitoring code exists, but production DSN, source maps, release tagging, alerts, ownership, retention, and a test incident are unproven.
9. Self-service data export/portability is missing; retention windows, evidence retention, orphan-media cleanup, legal holds, and deletion-job monitoring need policy and implementation.
10. Admin lacks dedicated operational views for push attempts, admin sessions/permissions, onboarding/dating audit events, read receipts, answer reactions, retention jobs, export requests, webhook reconciliation, and deletion-worker health.
11. Fifty foreign keys lack a matching leading index, and no realistic concurrency/load/soak proof exists.

## Product scope gaps

- Voice/video calling is not implemented.
- A general buy/sell marketplace is not implemented; commerce currently covers services/listings.
- Apple sign-in is absent.
- Feature flags do not consistently gate active app behavior.
- Some event/service/payment schema states cannot be completed by current user flows.

## External evidence still required

These are not counted as passed or as confirmed code defects:

- Supabase Dashboard site/redirect URLs, CAPTCHA, SMTP, leaked-password protection, MFA policy, rate limits, Edge secret names, and schedules.
- App Store Connect agreements, privacy labels, age rating, screenshots, review notes, products, and TestFlight groups.
- Play Console Data Safety, content rating, deletion URL, billing products, app signing, internal testing, and pre-launch report.
- APNs, FCM, Expo Push, RevenueCat, Sentry, email delivery, DNS, and support mailbox production state.
- Physical iPhone/Android layout, permissions, camera/photo picker, keyboard/safe areas, background/resume, deep links, VoiceOver/TalkBack, font scaling, reduced motion, switch/external keyboard, push, purchase restore, and deletion.
- Full restore into a separate clean Supabase project.

## Safe cleanup candidates

- Generated `.next`, `.next-admin-smoke`, and `.next-admin-live` directories are ignored and disposable.
- Legacy `apps/mobile` causes the critical root audit finding and should be isolated or removed only after confirming it is not part of release scope.
- `apps/api`, `packages/shared`, and `rork-2026-main/expo/mocks` appear outside the active Supabase-native runtime path, but references must be separated before deletion.
- `knip` output is not deletion proof until it is configured for Expo Router.

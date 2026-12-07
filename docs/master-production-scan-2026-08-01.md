# KurdLove master production scan

Date: 2026-08-01

Base commit scanned: `6ea2235fabc584a270677ee79c1b9be6487f292b`

Active launch path:

- App: `rork-2026-main/expo`
- Admin: `apps/web`
- Backend: Supabase project `eauapgyhgzzasibwfxpp`
- Database contract: `supabase/migrations`
- Server operations: `supabase/functions`

This report reflects the working tree after scan repairs and production security migration `202608010001_security_boundary_hardening.sql`. At scan completion, the changes had not yet been committed or pushed.

Post-scan update 2026-08-02: the scan baseline was committed and pushed as `3d20f7cd`. EAS preview/production environment drift was corrected and the dedicated scan now passes. Closed-beta registration is fail-closed in both EAS environments; email-confirmed signup can resume safely, and migration `202608020002` installs the invite-only Auth hook function. Hosted hook/CAPTCHA/SMTP/rate-limit verification and the deletion worker remain blocked on renewed Supabase management authorization.

## Executive verdict

**The full automatically executable scan is complete. The codebase is healthier, but the app is still NO-GO for public App Store and Google Play launch.**

The previous scan had three kinds of gaps: commands that stopped because of orchestration timeouts, scanners that assumed old code patterns, and external/native surfaces that cannot be proven from the repository. Those causes are now separated instead of being reported as generic failures.

The most serious live security findings were fixed and retested:

1. Anonymous reads of profile email, birthday, and exact location are blocked.
2. Authenticated users cannot read another user's private profile fields or exact coordinates.
3. Public profile location RPCs return no more than one decimal of coordinate precision.
4. Anonymous callers cannot execute privileged notification writes.
5. Content owners cannot restore an admin-rejected moderation status.
6. Anonymous users now have zero executable writer `SECURITY DEFINER` functions.

A disposable two-user lifecycle then passed registration, onboarding, profile photos, moderation, swipes, match, message requests, chat, messages/media/read receipts, posts, comments, reactions, stories, Q&A, events, services, reviews, notifications, reports, push-device lifecycle, and account deletion. All test users, rows, and nine storage objects were removed afterward.

Public launch remains blocked by native/store proof, EAS environment drift, admin MFA, a missing deployed deletion worker, legal consent records, missing real launch data, payment configuration, accessibility debt, and other external operational work detailed below.

## Evidence levels

| Level | Meaning |
| --- | --- |
| Verified live | Exercised against the active Supabase project or a real remote provider API. |
| Verified local | Built or exercised in the repository/browser with deterministic local state. |
| Static | Source, migrations, policies, or configuration were traced but not exercised in the final native environment. |
| External/manual | Requires provider dashboard access, physical devices, store consoles, DNS, email delivery, or business/legal decisions. |

Local fixture UI tests are not counted as proof of live persistence. Live database tests are not counted as proof of iOS/Android behavior.

## Scan completion matrix

| Surface | Status | Evidence |
| --- | --- | --- |
| Root release chain | Passed | `pnpm release:ci`, 776.3 seconds, exit 0 |
| Package/script integrity | Passed | 231 scripts checked |
| Active app live-surface guard | Passed | 76 production functions checked |
| App TypeScript | Passed | `npx tsc --noEmit` |
| Admin production build | Passed | Included in release chain |
| Expo web build | Passed | Included in release chain |
| Route references | Passed | 174 static route references |
| Responsive route scan | Passed | 69 routes at 5 viewports, 345 opens, no blanks/errors/overflow |
| Fixture interaction scan | Passed | 77 of 77 scenarios |
| Authenticated admin browser scan | Passed | 20 sections, 0 failed responses, console errors, page errors, or overflow |
| Live two-user lifecycle | Passed | Full mutual lifecycle plus cleanup |
| Active adversarial boundary tests | Passed | 6 of 6 attacks blocked |
| Admin role matrix | Passed with MFA gap | Role boundaries pass; session is AAL1 |
| Admin Edge smoke | Passed | Disabled synthetic endpoints, authorized mutation, audit row |
| Account deletion queue transaction | Passed | Claim, retry, failure, completion, metadata; rolled back |
| Backup/config drill | Passed with external gap | 10 config tables and 87 migrations; no full external restore |
| Dependency audit, active Expo | Passed | 0 production advisories |
| Dependency audit, whole monorepo | Failed | 18 production advisories, mostly legacy plus active Next/sharp |
| Accessibility, active app web | Failed | 67 of 69 routes affected |
| Accessibility, admin web | Failed | All 20 admin sections affected |
| EAS configuration scan | Failed | Preview/production anon key belongs to old Supabase project |
| Current native artifact proof | Failed | Latest successful artifacts are from an older commit |
| Supabase Edge deployment | Partial | 19 of 20 deployed; deletion processor is missing |
| Production data readiness | Failed by design/data | 10 incomplete QA profiles, no launch-ready real activity |
| Store-console review | External/manual | No authenticated App Store Connect or Play Console proof |
| Physical native QA | External/manual | No retained iPhone/Android device matrix |

## What stopped and why

| Previous stop | Root cause | Resolution |
| --- | --- | --- |
| `release:ci` appeared to fail after five minutes | The orchestration timeout was shorter than the 13-minute scan | Timeout raised; complete chain passed twice after fixes |
| Supabase target scripts reported missing environment | Scripts did not load the existing local target context | Shared allowlisted env loader added to all target scanners |
| Migration plan could not find target project | Migration runner was the remaining script without the loader | Runner updated; 87 of 87 migrations now applied |
| Admin browser requests returned 400 | Counts selected nonexistent `id` columns on composite-key tables | `post_reactions.post_id` and `event_rsvps.event_id` used instead |
| Auth smoke failed after hardening | Scanner treated an intentional 401/403 as an error | Scanner now accepts empty RLS response or 401/403 as denial proof |
| Live lifecycle failed on profile upsert | `ON CONFLICT` required SELECT access to private columns | Owner-scoped profile update replaces unsafe upsert |
| Live-surface guard required `.upsert()` | Static guard encoded an obsolete implementation detail | Guard now verifies owner-scoped update and user-id predicate |
| Implementation guard missed centralized profile fields | Guard searched for an old literal select string | Guard now recognizes the centralized public field contract |
| Secrets scanner flagged accessibility scanner | Test cleanup referenced the known auth storage key | Scanner file added to the narrow test-only allowlist |
| Supabase CLI management operations fail | Stored CLI management token is stale/invalid | Database/API scans use scoped credentials; Dashboard-only checks remain external |
| Browser Dashboard automation unavailable | No controllable signed-in browser existed in the tool session | Dashboard settings are explicitly marked unverified |

## Fixed during this scan

### Live security boundary

Migration `202608010001_security_boundary_hardening.sql` was first executed inside a real database transaction and rolled back. It then applied successfully to production.

- `can_view_public_profile` now requires an authenticated viewer.
- Direct profile reads expose only an explicit public column set.
- Owners read email and birthday through `get_my_private_profile()`.
- Public ages are returned without exposing birth dates.
- Other users cannot select `user_locations` directly.
- `public_profile_locations()` returns city/country and coordinates rounded to one decimal.
- Moderation-status changes are admin/service owned on every table using `moderation_status`.
- Execute permission was removed from API roles for all security-definer functions, then explicitly restored only where intended.
- Anonymous writer definers changed from 34 to 0.
- Authenticated writer definers are limited to six intended RPCs: beta acceptance, two synthetic admin operations, conversation creation, match creation, and unmatch.
- `create_real_activity_notification` is service-role only.

The active negative tests now report false for all exposure flags:

- `anonymousSensitiveProfileReadable`
- `anonymousExactLocationReadable`
- `authenticatedCrossUserExactLocationReadable`
- `authenticatedCrossUserPrivateProfileReadable`
- `anonymousNotificationRpcExecutable`
- `rejectedOwnerCouldReapprove`

### Live profile/media contract

The scan found that events, questions, and service reviews selected `profiles.avatar_url`, a column that does not exist. This would have produced live 400 responses once real author rows existed.

- All invalid `avatar_url` selects were removed.
- Approved primary images are now loaded from `profile_photos`.
- Existing external-photo safety checks and signed Supabase media URLs are reused.

### Admin readiness counts

- Post reactions now count `post_id`.
- Event RSVPs now count `event_id`.
- Authenticated admin browser scan passes all 20 sections.

### Scan infrastructure

Added reusable scans for authenticated admin rendering, active app accessibility, EAS environment drift, Edge deployment, production schema/readiness, performance, profile columns, security-definer exposure, and rollback-only migration compilation.

## Verified live lifecycle

The disposable run used two distinct users and verified:

- Registration attempt and confirmed login. Public email signup hit the provider rate limit, so both accounts used controlled admin fallback.
- Complete profiles, location, dating preferences, settings, photos, and admin photo approval.
- Follow/unfollow, connections, hide/restore, block/unblock, and cross-user edit denial.
- Verification selfie upload, submission, admin approval, and privacy from the other user.
- Feed post, post media, comment, reactions, save/hide toggles, and owner deletion.
- Story creation, view, reaction, unlike/relike, and deletion.
- Question, answer, answer reaction, saves, and deletion.
- Event creation, media, admin approval, RSVP/cancel/restore, save, and deletion.
- Service provider, service, offering, gallery, approval, contact, review, and deletion.
- Message request decline/accept, conversation creation, two messages, attachment access, and read receipt.
- Pass, undo, like, duplicate idempotence, superlike, reciprocal match, and self-swipe denial.
- Push-device register/disable and token privacy.
- Report submission, evidence media, and evidence privacy.
- Generated notifications, mark-read, and cross-user update denial.
- Immediate profile closure, durable deletion queue, push disablement, and cleanup.

Cleanup removed both auth users, all test rows, and nine storage objects. Production remains free of synthetic test activity created by this scan.

## Remaining P0 release blockers

### 1. EAS production environment points partly to the old Supabase project (resolved 2026-08-02)

Remote EAS preview and production values previously contained the old project `wufxbhlxtocleksbvvho`. Both environments now point to `eauapgyhgzzasibwfxpp` and use the matching anon key. The environment scanner passes.

Remaining proof:

1. Rebuild from the current commit.
2. Install and test the resulting iOS and Android artifacts.

### 2. No current store-ready native artifacts

Latest known successful internal builds are from commit `ec8c5ea1...`, not this scan's code. There is no retained current TestFlight build or Play internal-production artifact.

Required proof includes fresh install, signup/login, permissions, camera/photo picker, keyboard, safe areas, background/resume, expired sessions, deep links, push, purchase restore, and account deletion on physical iPhone and Android devices.

### 3. Admin MFA enrollment gate is built; live AAL2 is not yet proven

The admin now identifies the signed-in operator through the operator's own profile, blocks dashboard loading below AAL2, enrolls a TOTP authenticator with QR/manual secret, and challenges verified factors before loading privileged data. The production build and admin integrity gate pass. The live role matrix still reports the real super-admin password session as `aal1`; `runtimeMfaAal2Verified=false`.

Required before database/Edge enforcement: deploy the web admin to its chosen HTTPS host, enroll a real factor, create and enroll a second super admin, verify recovery, then require AAL2 in database and Edge boundaries and rerun the destructive-action matrix. Enforcing first would lock out every current admin.

### 4. Account deletion processor is not deployed

Nineteen of twenty Edge Functions are deployed. `process-account-deletions` returns 404. Its schedule and remote secrets are also unverified because the management token/browser session is unavailable.

The in-app request and durable queue work, but final auth/storage deletion is not operational until this worker is deployed and scheduled.

### 5. Legal consent machinery is deployed; final legal publication remains

Migration `202608020001_versioned_legal_consents.sql` now stores immutable policy snapshots, checksums, versions, server timestamps, locale, source, platform, and app version for terms, privacy, community guidelines, safety, and explicit sensitive-data consent. Email and Google registration require consent, outdated accounts are routed through re-consent, Settings shows the live status, public dating profiles require current consent, and admin can inspect consent history. The controlled two-user lifecycle passed this boundary and removed its disposable evidence afterward.

Still required: owner/legal review of the final policy text, public privacy/support/deletion URLs, store privacy declarations, and account export/erasure documentation. The 10 real QA users must accept the policies themselves; consent must not be backfilled by admin.

### 6. No real launch-ready user/data round

Current production data has:

- 10 real incomplete QA profiles
- 0 real active launch-ready profiles
- 0 approved real profile photos
- 0 swipes, matches, conversations, messages, posts, comments, stories, questions, answers, events, RSVPs, services, reviews, notifications, or enabled push devices

The automated lifecycle proves the machinery, but not a human beta round. Complete the 10 QA accounts using owned email aliases and real consent, then run the role matrix on physical devices.

### 7. Payment and commercial launch are disabled/incomplete

The payment webhook has a secret boundary, but paid listing/premium flows are not configured end to end. RevenueCat/store products, receipts, restore, refunds, entitlement reconciliation, tax/business rules, and admin finance operations need provider and store proof.

Do not expose purchase UI as production-ready until Apple/Google billing and server-side entitlement tests pass.

## Remaining P1 technical work

### Accessibility

Active app web scan: 69 routes, 67 affected.

- `color-contrast`: 423 nodes
- `aria-required-parent`: 312
- `aria-required-attr`: 185
- `image-alt`: 9
- `aria-progressbar-name`: 6
- `nested-interactive`: 3
- `scrollable-region-focusable`: 1
- 140 serious/critical route-rule findings

All 20 admin sections have contrast findings: 76 contrast nodes in total. Launch/Action also have 2 prohibited ARIA attributes. Physical VoiceOver, TalkBack, Dynamic Type/font scaling, reduced motion, switch control, and external keyboard testing remain manual.

### Root dependency advisories

Active Expo production audit is clean. Whole-monorepo production audit has 18 advisories: 1 critical, 9 high, 7 moderate, 1 low.

- Active admin: Next 15.5.18 should move to the audited fixed 15.5.21+ line.
- Active image tooling: sharp 0.34.5 should move to 0.35.0+ after compatibility verification.
- Legacy mobile dependencies contain the critical `websocket-driver` finding.
- Other advisories include `brace-expansion`, `js-yaml`, `postcss`, `shell-quote`, `protobufjs`, and `body-parser`.

Use non-breaking upgrades first and rerun the complete release chain; do not use forced audit upgrades.

### Abuse prevention and signup delivery

Public signup reached a 429 during the lifecycle. CAPTCHA, production SMTP, per-IP/device/account limits, media quotas, message/swipe/report throttles, and abuse alerts are not proven. Supabase defaults alone are not a complete abuse strategy.

### Realtime behavior

No tables are currently in the Realtime publication. Chat, matches, notifications, comments, and moderation updates rely on refresh/refetch behavior. Decide which tables need realtime, apply participant-safe filters, and load-test fan-out before enabling broadly.

### Push operations

Device registration and queue logic are implemented, but native token acquisition, Expo/APNs/FCM credentials, delivery receipts, invalid-token cleanup, retry/dead-letter alerts, quiet hours, and physical-device delivery are not proven.

### Monitoring and incident response

Privacy-redacted Sentry integration exists, but production DSN, release/source-map upload, alert routing, ownership, retention, and a test incident are not proven.

### Data export and retention

Account deletion exists, but user self-export/portability is missing. Formal retention windows, media orphan cleanup, report evidence retention, legal holds, and deletion-job monitoring must be defined.

### Admin operational coverage

Admin covers the main launch surfaces, but lacks first-class operational views for push queue/attempts, admin sessions/permission assignments, onboarding/dating audit events, message read receipts, answer reactions, retention jobs, export requests, webhook reconciliation, and deletion worker health.

### Product scope gaps

- Voice/video calling is not implemented.
- A general buy/sell marketplace is not implemented; current commerce is services/listings.
- Apple login is absent. If another third-party login is offered on iOS, store requirements must be evaluated and implemented.
- Feature flags exist in data/admin but do not consistently gate active app behavior.
- Some event/service/payment states are wider in the schema than the current user flow can complete.

## Performance and database state

- PostgreSQL 17.6
- Database size during scan: approximately 26.6 MB
- 79 public tables including PostGIS-owned objects
- 130 RLS policies before the hardening migration; all KurdLove business tables remain RLS enabled
- 181 security-definer functions after adding the hardened profile/privacy and admin profile-read boundaries
- 0 anonymous writer definers
- 8 storage buckets and 0 objects after test cleanup
- 100 sequential safe Supabase requests: median 60 ms, p95 104 ms, max 625 ms
- 50 foreign keys lack a matching leading index
- `profiles` has high sequential-scan counts relative to index scans
- No scale/load/soak proof exists for realistic launch concurrency

The project is not currently service-restricted. Historical billing averages can lag, so Dashboard usage should still be monitored.

## External state not fully scanned

These were not silently counted as passed:

- Supabase Dashboard values for site URL, redirect URLs, CAPTCHA, SMTP, leaked-password protection, MFA policy, rate limits, Edge secret names, and schedules
- App Store Connect agreements, privacy nutrition labels, age rating, IAP products, review notes, TestFlight groups, and screenshots
- Play Console Data Safety, content rating, account-deletion URL, billing products, internal testing, pre-launch report, and app signing
- APNs, FCM, Expo push, RevenueCat, Sentry, email delivery, DNS, and support mailbox production state
- Physical-device visual/accessibility/performance behavior
- Full backup restore into a separate clean project

The blockers are access/evidence blockers, not proof that the settings are correct.

## Old code and space candidates

Do not delete these blindly; separate active release scripts first.

- `apps/mobile` source is small, but its legacy dependency tree causes the critical root audit finding.
- `apps/api` and `packages/shared` are not required by the active Supabase-native launch path, yet root scripts/docs still reference legacy surfaces.
- `rork-2026-main/expo/mocks` has no active runtime imports.
- `.next`, `.next-admin-smoke`, and `.next-admin-live` are generated/ignored and together use roughly 1.23 GB.
- Active Expo `node_modules` is roughly 447 MB; `.tmp` and `dist` are generated.
- Hosted synthetic photo pool is roughly 98 MB; documentation assets are roughly 103 MB.
- `knip` reported 250 items but has no Expo-router-aware configuration, so its result is not safe deletion evidence.

## Exact next production order

1. Correct EAS preview/production Supabase variables. Completed; rebuild artifacts to prove them on devices.
2. Deploy and schedule `process-account-deletions`; verify remote secrets without printing them.
3. Enforce admin MFA and rerun the admin matrix at AAL2.
4. Publish reviewed legal/support/deletion URLs and add user data export. Versioned in-app consent and admin evidence are completed.
5. Repair web/native accessibility findings in batches, rerunning route scans after each batch.
6. Apply non-breaking active dependency upgrades and rerun audit/release CI.
7. Configure production SMTP/CAPTCHA/rate limits and prove normal signup without admin fallback.
8. Configure push providers, monitoring, and operational alerts.
9. Finish payments/receipts/restore/refund only if paid launch remains in scope.
10. Build current iOS/Android artifacts from the final commit.
11. Complete the 10-account human beta round on physical devices and retain screenshots/logs.
12. Run a clean-project backup restore drill.
13. Complete App Store Connect and Play Console submissions only after all gates above are green.

## Final release gate

Public release requires all of the following at the same final commit:

- `pnpm release:ci` passes.
- Active app and root production audits have accepted/fixed risk.
- Live adversarial security and two-user lifecycle pass with cleanup.
- EAS environment points only to the current Supabase project.
- Current signed iOS and Android artifacts pass the physical-device matrix.
- Admin MFA/AAL2, deletion worker, push, monitoring, legal consent, and provider secrets are proven.
- Accessibility blockers are resolved or formally accepted with a remediation deadline.
- Ten real beta accounts complete the launch matrix with approved photos and real consent.
- Store privacy, safety, billing, deletion, screenshots, support URLs, and review notes are complete.

Until then, the correct status is **technically testable and materially hardened, but not ready for public store launch**.

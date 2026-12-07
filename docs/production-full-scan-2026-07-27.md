# KurdLove full production scan

Date: 2026-07-27
Scope: active Expo/Rork app, web admin, native release configuration, EAS packaging, responsive layout, payments, safety, push, and release housekeeping. Supabase runtime verification is explicitly deferred in the current work block.

## Executive verdict

KurdLove is **not ready for public App Store or Google Play publication yet**.

The local codebase is in good condition: type checks, lint, route integrity, environment guards, admin release checks, Android bundling, all 77 browser interaction checks, and all 345 responsive route checks pass. The remaining blockers are primarily native cloud-build/device proof, store/payment setup, live-service proof, and release operations.

Do not enable public payments or submit store builds until all P0 gates below pass.

## What was scanned

| Surface | Inventory |
| --- | ---: |
| Expo route files | 60 |
| Concrete app URL variants exercised | 69 |
| Responsive app route opens | 345 |
| Admin sections | 20 |
| Supabase Edge Functions excluding `_shared` | 19 |
| Supabase migrations | 80 |
| Production app functions checked statically | 76 |
| Package scripts checked | 207 across 10 packages |
| Static route references checked | 174 |
| Documented environment variables | 48 |

The 20 admin sections are: Action Center, Case Center, Users, Beta Invites, Photo Verification, Report Queue, Safety Enforcement, Posts, Stories, Events, Questions, Service Review, Payments, Paid Users, Membership Plans, Payment Health, Master Data, Ops Status, Audit Log, and the synthetic-user cleanup surface.

## Verified locally

### App and code

- The complete non-live-service release chain passes: 207 package scripts, 13 pressable component types, 174 route references, environment/configuration guards, secret scanning, network boundaries, runtime hygiene, admin isolation, implementation integrity, the admin production build, Expo TypeScript, and Expo lint.
- TypeScript and Expo lint pass.
- Admin production build passes.
- No obvious hardcoded secrets were found.
- Frontend network calls stay inside approved clients.
- No debug console calls, debugger statements, TypeScript suppression directives, browser alerts, or dynamic evaluation were found in frontend runtime code.
- Active app and admin are Supabase-native and do not require the older Prisma API path.
- Synthetic user creation/upload functions are disabled in production.
- Native app identity is configured as `com.kurdlove.app` for iOS and Android.
- Icons, splash image, adaptive icon, favicon, legal boundaries, privacy, and safety release guards pass their local checks.

### Responsive app coverage

Every one of the 69 URL variants was opened at:

- 320 x 568, small iPhone class
- 390 x 844, modern iPhone class
- 412 x 915, modern Android class
- 768 x 1024, tablet class
- 1440 x 900, desktop/web class

Result: 345 successful route opens, no blank pages, no missing routes, no blocked JavaScript errors, no accidental redirect to the welcome page, and no document-level horizontal overflow.

This proves route rendering and basic responsive width. It does **not** replace physical-device QA for keyboards, safe areas, notches, native permission sheets, camera/photo picker, maps, audio, push, slow networks, or background/resume behavior.

### Admin coverage

- Admin release gate passes.
- The production admin build compiles and type-checks.
- Five HTTP smoke requests pass.
- `/` redirects to `/admin` correctly.
- Admin login and critical CSS markers load correctly.
- Login layout has no horizontal overflow at the five viewport sizes above.

The 20 logged-in sections and their live write actions were inspected statically, but cannot be runtime-certified until Supabase is reachable and a real admin session can load production rows.

### Android packaging

The first EAS preview build, ID `2fe8634f-e07c-4a63-aea1-87ad7a96cd29`, failed. The exact cause was that `.easignore` excluded the nested app folder `lib/supabase`, so Android could not resolve `@/lib/supabase/client`.

The ignore rules are now anchored to repository-root folders. A new inspected archive includes:

- `rork-2026-main/expo/lib/supabase/client.ts`
- `rork-2026-main/expo/lib/supabase/auth.ts`
- the active chat route
- the app's own scripts

Unrelated root products remain empty in the inspected archive. A local Android/Hermes export passes all 3,463 modules.

Android build `7ff77175-504c-4015-a607-a758b5e31da5` later failed in Gradle because its earlier archive still contained the global `brace-expansion` 5 override. React Native codegen's legacy `minimatch` 3 expected a callable export and stopped with `TypeError: expand is not a function` while generating schemas for async storage and native alert.

The corrected dependency tree now passes full Android code generation locally for every native module. A new repaired EAS Android preview build, ID `8d198370-11e9-48e1-ab2e-06d6484e043f`, is submitted and waiting in the Expo queue: `https://expo.dev/accounts/lallo/projects/kurdlove/builds/8d198370-11e9-48e1-ab2e-06d6484e043f`. It is not release evidence until it finishes successfully and is installed on physical devices.

### iOS packaging

The first simulator build, ID `471d41a4-50ee-4003-ab12-e2cccdfeea4f`, failed during pod installation. The cause was a global `brace-expansion` override that forced modern version 5 into React Native's legacy `minimatch` 3 code. Version 5 exports an object while the legacy consumer expects a callable function.

The dependency tree is now split correctly:

- modern `minimatch` 10 uses `brace-expansion` 5.0.6,
- Expo's `minimatch` 9 uses 2.1.1,
- React Native codegen's `minimatch` 3 uses 1.1.16.

The package lock passes an offline clean-install dry run, and full local iOS code generation now completes for async storage, gesture handler, safe area, screens, SVG, and worklets. The repaired simulator build, ID `30c0ab93-f0a2-4e06-97d2-9573f8cba462`, finished successfully in EAS: `https://expo.dev/accounts/lallo/projects/kurdlove/builds/30c0ab93-f0a2-4e06-97d2-9573f8cba462`.

A physical-device/TestFlight build remains blocked until suitable Apple signing credentials and provisioning are available to the non-interactive build path.

## Interaction-test result

The browser QA runner now seeds a production-shaped, isolated local dataset only when explicit local E2E access is enabled. Production and EAS profiles continue to force E2E access off.

Result: **77 passed, 0 failed, 0 skipped**.

The passing workflows cover navigation, onboarding state, profiles, swipe/match/chat, posts/comments, stories, questions, events, services, reviews, reports, blocking, account settings, premium unavailable behavior, confirmations, filters, and local persistence. The repair also exposed and fixed a real web layering issue: confirmation dialogs now render above comments/service sheets through a document-level portal. Local comment deletion now updates the optimistic cache correctly.

This deterministic suite proves browser behavior against isolated QA data. It does not prove live RLS, remote persistence, native permissions, native purchases, push delivery, or physical-device behavior.

## P0 blockers before store submission

### 1. Supabase service health is not certified

The read-only probe could not reach Auth, Storage, or REST/RPC from this machine. The project also has a known storage/billing restriction history. Public release must wait until all three services return normal responses and the Supabase dashboard shows no active restriction or expiring grace-period blocker.

Required proof:

- Auth signup/login/session refresh works.
- Storage upload/read/delete works for real user media.
- REST/RPC reads and writes work under real RLS policies.
- All new migrations and Edge Functions are deployed to the intended production project.
- Remote disabled synthetic functions return their expected safe status.

### 2. Android and iOS release builds

- Wait for the repaired Android EAS preview build and require a successful artifact.
- Install the APK on at least one Samsung and one other Android device.
- The repaired iOS simulator build passes; create a signed physical-device/TestFlight build through the approved Apple test path.
- Confirm native startup, deep links, permissions, safe areas, background/resume, crash-free launch, and release version/build numbers.

The old Android cloud build is failed and cannot be used for release evidence.

### 3. Payments are intentionally disabled

`EXPO_PUBLIC_PAYMENTS_ENABLED=false` in production. Native purchase code and receipt tables exist, but public payment behavior is not enabled or proven.

Before enabling:

- Create and approve matching Apple and Google products/subscriptions.
- Configure the real native purchase provider and production credentials.
- Verify purchase, pending purchase, cancellation, restore, renewal, expiration, refund, duplicate webhook, and cross-device restore.
- Confirm Apple/Google receipt identifiers are stored once and reconciled.
- Confirm admin can inspect payment, entitlement, receipt, refund, and failure history.
- Keep the former web checkout disabled for digital in-app benefits.

### 4. Marketplace payment confirmation is incomplete

`service-listing-payment-confirmed` returns HTTP 501. Decide whether paid service listings are part of launch. If yes, implement and test it. If no, remove or hide every user/admin control that implies paid listing activation.

### 5. Synthetic photo host is missing

The local curated pool is healthy: 360 files, 1.84 MB, above the recommended minimum of 345. `SYNTHETIC_PHOTO_POOL_BASE_URL` is missing, so production import cannot resolve the public `/synthetic-pool` URLs.

Set the real HTTPS host, verify all URLs, then sync synthetic profiles. Real-user uploads must remain in private/controlled storage according to the media policy.

### 6. End-to-end launch round is incomplete

Complete the planned 10-account round on real iPhone/Android installations. It must cover registration, onboarding, profile photos, swipe, match, chat, message requests, feed, comments, stories, questions/answers, events/RSVP, services/contact/reviews, reports, block/hide, verification, notifications, push, and account deletion.

Admin must inspect and act on the rows generated by that same round.

## P1 release work

1. Keep the isolated QA fixtures synchronized with production contracts; all 77 current flows are deterministic and passing.
2. Run dependency vulnerability audits. This was not executed because npm would receive private package names and versions without explicit user authorization.
3. Verify push on real devices: token registration, queue, delivery, invalid-token cleanup, opt-out, tap routing, and duplicate prevention.
4. Verify email delivery, beta aliases, reset-password links, rate limits, and abuse controls.
5. Verify account deletion queue, media deletion, retention/legal exceptions, audit trail, and final sign-out.
6. Complete Apple App Privacy and Google Data Safety declarations using the actual collected data and SDKs.
7. Prepare store listing copy, screenshots for required device classes, support/privacy URLs, age/content ratings, review notes, demo/review account, category, territories, pricing, and contact details.
8. Test accessibility with screen readers, dynamic text, contrast, reduced motion, focus order, and touch target sizes.
9. Test offline, airplane mode, timeout, retry, duplicate tap, interrupted upload, expired session, restricted account, and deleted-content states.
10. Add crash/error monitoring and a launch rollback/incident procedure before public traffic.

## Size and performance findings

- Android export: approximately 43.34 MB before store packaging.
- App-owned assets: 22 files, approximately 38.74 MB after lossless optimization.
- The 18 welcome/onboarding PNG files are approximately 38.33 MB in total. Lossless recompression saved 1.11 MB with identical decoded pixels and unchanged dimensions.
- Android Hermes bundle: approximately 9.28 MB.
- Web JavaScript exports: approximately 6.37 MB before transfer compression.
- Admin first-load JavaScript for `/admin`: approximately 217 KB.

Optimize the large PNG files to modern, device-appropriate sizes and avoid loading all welcome/onboarding scenes at startup. Re-run visual comparison after optimization.

Local disk usage is not the same as shipped app size:

- root `node_modules`: about 2.21 GB
- Expo app `node_modules`: about 403 MB
- generated admin build folders: about 333 MB combined
- generated Expo web `dist`: about 40.6 MB

These generated folders can be recreated and are ignored from release archives. They may be cleaned for disk space when no server/build is using them.

## Old or removable candidates

Do not delete these blindly. Remove them only after a dedicated dependency/reference commit and a full check.

- `rork-2026-main/expo/mocks`: 12 files, about 0.11 MB, with no current import references. They are obsolete runtime data and also explain why old interaction expectations no longer match the app.
- `apps/mobile`: older mobile implementation, about 1.28 MB of source. The active launch app is `rork-2026-main/expo`.
- `apps/api`: older Prisma/API implementation, about 1.07 MB of source excluding generated/dependency output. The active launch app/admin path is Supabase-native.
- `packages/shared`: legacy shared package candidate; verify remaining imports before removal.
- generated `.next*`, `dist`, `.expo`, `.tmp`, and local build folders: safe disk-cleanup candidates when stopped, never source-of-truth code.

EAS packaging currently uploads about 225 MB because VCS-mode archiving includes a large Git history even though `.easignore` excludes build output and unrelated products. A no-VCS inspection produced an approximately 43 MB archive with no `.git` content, but Expo does not recommend no-VCS mode as the default. Repository-history maintenance should be handled as a separate reviewed operation; it does not increase the installed app size.

`our-love-story/` is unrelated user work and must not be removed or included in KurdLove release archives.

## Exact completion order

1. Finish the queued Android build; the repaired iOS simulator cloud build is already green.
2. Configure Apple signing/provisioning and create an installable iOS/TestFlight build.
3. Install both platforms on physical devices and execute the full 10-account launch round.
4. Decide the paid-service-listing launch scope and resolve or hide the HTTP 501 function.
5. Configure Apple/Google products and native purchase provider, then pass sandbox purchase/restore/refund tests.
6. Verify push, deep links, permissions, camera/photos, audio, maps, background/resume, slow network, and session recovery on real devices.
7. Optimize large images and repeat visual QA on required store device classes.
8. Complete accessibility, privacy declarations, age rating, store copy, screenshots, review account, support URLs, signing, and rollback procedures.
9. Run dependency vulnerability audit after explicit approval for sharing the dependency manifest with the package registry.
10. Return to the deferred Supabase block: health, quota state, migrations/functions, hosted synthetic images, real RLS/persistence, and admin/live-data verification.
11. Tag/commit only reviewed source changes; exclude generated folders and unrelated projects.

## Release gate

Public release is allowed only when:

- every P0 item is closed with evidence,
- Android and iOS installable builds both pass physical-device QA,
- payments remain disabled or pass full store sandbox certification,
- Supabase has no active restriction,
- admin can inspect and control every launch-critical workflow,
- and the final release commit is reproducible from a clean checkout.

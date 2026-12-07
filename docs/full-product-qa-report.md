# KurdLove Full Product QA Report

Generated: 2026-08-02

## Result

The automated app, admin, database, security-boundary, browser, and build checks pass.
The controlled Supabase lifecycle test also passes and removes every disposable account, activity row, and uploaded test file when it finishes.
The latest run removed 73 orphaned QA image objects from earlier test runs, removed all 9 files created by the new run, and verified 0 remaining storage objects.

This report does not claim that external Apple, Google, email-provider, payment-provider, or physical-device behavior has been tested. Those boundaries are listed separately below.

## Automated Coverage Passed

### Registration and onboarding

- Public email registration boundary was called.
- The latest run created both disposable users through the public registration path without an admin fallback.
- Two distinct users signed in.
- Both users completed profiles, location, dating preferences, privacy settings, notification settings, and profile photos.
- Admin approved both profile photos.
- Both profiles passed the real launch-ready profile rules.

### Profile, privacy, and safety

- Follow profile.
- Request and accept a connection.
- Unfollow and follow again.
- Remove and restore a connection as the original request receiver.
- Hide and restore a profile.
- Block and unblock a profile.
- Confirm that a blocked profile is no longer visible to the blocked user.
- Upload a verification selfie, submit verification, approve it in admin, and verify the profile badge state.
- Submit a report with private evidence media.
- Mark an in-app notification as read.
- Register a push device record.
- Run self-service account deletion, immediately close public visibility, create the durable deletion queue item, revoke the session, and disable the push device.

### Dating and chat

- Like and super-like between two users.
- Pass, undo, reject a self-swipe, and keep duplicate likes idempotent.
- Create a mutual match.
- Send, decline, resend, and accept message requests.
- Create a conversation.
- Send messages in both directions.
- Upload and attach private message media.
- Create a read receipt.

### Community

- Create a post with media.
- Comment on a post.
- React to a post and a comment.
- Unlike and re-like posts, comments, stories, and answers.
- Save, unsave, and save posts, questions, and events again.
- Hide and restore a post.
- Create, view, and react to a story.
- Create a question and answer.
- React to an answer and save a question.

### Events and services

- Create an event with media and approve it in admin.
- RSVP, cancel the RSVP, restore it, and save/unsave an event.
- Create a service provider, service, offering, and gallery image.
- Approve provider, service, offering, and review in admin.
- Send a service contact request.
- Add a service review.
- Delete owned posts, comments, stories, answers, questions, events, service providers, and service reviews.
- Deny non-owner deletion attempts against posts, events, and service providers.
- Reject pending content through admin and persist the rejected state.
- Deny cross-user profile, settings, notification, and push-token access.
- Keep verification images and report evidence private while allowing both chat participants to read private chat media.

### App and admin interfaces

- 77 of 77 browser interaction scenarios passed.
- Every registered app route passed at 390 x 844.
- Critical routes passed at 360 x 800 and 430 x 932.
- No tested route produced a page error, console error, or horizontal overflow.
- Admin authentication guard, production build, live page, isolated smoke test, moderation access, master-data mutation, audit logging, and disabled synthetic functions passed.
- The automated admin matrix denied missing/invalid sessions, ordinary members, suspended/deleted admins, ordinary admins on super-admin routes, and synthetic activation while allowing the expected active admin and super-admin boundaries.
- Admin payment detail exposes membership, entitlements, receipts/refunds, provider events, and safely ignored stale-event evidence while provider mutations remain unavailable.

### Code, database, and release checks

- Full monorepo check passed.
- Expo typecheck and lint passed.
- Admin production build passed.
- API typecheck/build and Prisma validation passed.
- 296 static route references and 76 live Supabase app functions passed integrity checks.
- Secret, network, runtime, authorization, native identity, native asset, legal, privacy, and store-readiness guards passed.
- The full `pnpm release:ci` gate passed on 2026-07-31: every registered route and all 77 browser interaction scenarios completed with no failures.
- All 104 local Supabase migrations are applied to the target project; 0 remain.
- A rollback-only backup/recovery drill verified 10 critical configuration tables, all 85 migrations, and a zero-object storage inventory without exporting private user data.

## Production Bugs Found and Fixed

1. A user could submit a report, but the insert response was rejected by row-level security because reporters could not read their own report row. A migration now permits reporters to read their own reports while admins retain full access.
2. Self-service account deletion failed because Supabase installs `pgcrypto.digest` in the `extensions` schema. The deletion function now uses the qualified function and the complete deletion lifecycle passes.
3. Removing a profile connection only searched the requester-to-receiver direction. The original receiver could appear to disconnect while the relationship remained active. Connection lookup, removal, acceptance, and restoration now treat both users as one symmetric pair.
4. Lifecycle storage cleanup sent an empty `DELETE` request with a JSON content type and ignored the resulting error. Cleanup now omits that header for bodyless requests, fails visibly on deletion errors, removes only exact orphaned QA paths, and verifies every deleted object is gone.

## External or Physical-Device Tests Still Required

These cannot be proven by a browser or direct database test:

- Receive and open a real email confirmation link.
- Receive and open a real password-reset link.
- Sign in with real Apple and Google accounts. Native Apple code and nonce verification are implemented, but both providers are currently disabled in Supabase; provider configuration, private-email behavior, account linking, and first/returning login remain external proof.
- Purchase, restore, renew, cancel, and refund subscriptions through Apple and Google sandbox stores; verify receipts and webhooks.
- Complete any paid service-listing checkout through the configured live payment provider.
- Receive a real push notification on iPhone and Android, including foreground, background, and app-closed states.
- Test camera, photo-library, location, notification, and tracking permission prompts on physical devices.
- Test deep links, cold start, background/resume, offline recovery, poor network, and interrupted uploads on physical devices. Automated interrupted-upload compensation, durable resume/reconnect recovery, in-flight race protection, and authenticated live Storage cleanup now pass; native process suspension and force-close behavior remains device-only proof.
- Test long-background session expiry, cross-device revocation, offline restart, and Keychain/Keystore cleanup on physical devices. Automated invalid-session classification, retryable offline restore, stale-response protection, Auth-event synchronization, query-cache isolation, and live refresh-token revocation now pass.
- Test representative small/large iPhones and Android phones through TestFlight and Play internal testing.
- Complete App Store Connect and Google Play Console metadata, privacy declarations, age rating, review account, and reviewer notes.
- Enroll a real admin in MFA, verify an `aal2` session and recovery procedure, then enable server-side MFA enforcement.
- Restore a full encrypted database backup into a separate non-production project and record recovery time and data-integrity evidence.

The provider-independent payment ledger lifecycle now passes initial purchase, duplicate idempotency, newer expiration, stale-renewal rejection, exactly-one receipt, admin reconciliation evidence, and full disposable cleanup. This does not replace Apple/Google/RevenueCat sandbox or physical-device verification.

## Real Launch Data Status

The ten permanent QA accounts exist and their invitations are accepted, but onboarding is still 0 of 10. The production data gate therefore correctly remains blocked on 22 real-data requirements: completed profiles, approved photos, genuine dating/chat activity, community content, events, services, notifications, and one real native push device.

The passing lifecycle test does not satisfy those launch-data requirements because its two users and all their activity are intentionally deleted after verification. This prevents fake QA activity from being mistaken for real launch content.

## Product Scope Note

KurdLove currently has a service marketplace: providers, services, offerings, contacts, reviews, moderation, and listing/payment boundaries. It does not currently expose a separate general product marketplace for users to list and trade physical goods. If "buy and sell" means physical products rather than services, that is a new product module, not a missing connection in the existing service flow.

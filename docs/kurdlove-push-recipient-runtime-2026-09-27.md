# Push Recipient, Opening and Resume

Date: 27 September 2026. Scope: active Expo notification client and native push runtime. Priority 1 follow-up to the [environment/account isolation delivery](kurdlove-push-environment-scope-2026-09-27.md).

Status: scoped client changes, local source checks and normal platform exports completed. No backend, provider configuration, admin, real-account mutation, commit, push or publication changes.

## Reproduced Findings

The initial 34-case alternative-provider fixture produced 33 failures and one pass against the previous source. Several cases exercise the same underlying defect; these are not 33 independent production incidents.

- Alternative-API foreground presentation showed notifications without checking the signed-in recipient, including after logout.
- The alternative-provider response branch trusted push routing fields, skipped owned-record verification and never marked the notification as read.
- API notification reads/read-all used the current ambient credential without validating the initiating user or rejecting a changed session.
- Automatic registration/removal resume returned immediately for the alternative provider.
- Damaged native response envelopes could throw while constructing the deduplication key.

The server-side notification ID check in the Supabase branch also did not establish the destination: the destination still came from the push payload. The new regression verifies the stored destination wins over a forged payload.

## Implemented

1. A shared recipient guard uses the existing Supabase account subscription or API credential/revision capture and `/api/auth/me` proof. Wrong, missing or malformed recipients are refused. Supabase subscriptions and API guards are released after work and on runtime cleanup.
2. Foreground presentation checks the recipient on both providers. A 2.5-second client deadline returns all presentation flags as false on slow/unverifiable identity; a late result cannot revive the banner. The installed Expo handler documents a three-second response deadline. No new visible text or layout was added.
3. Opening requires an explicit matching recipient, a valid notification identifier and an owned stored notification. Only routing fields from that stored row are forwarded. Arbitrary payload destinations are ignored. Existing destination validation and target-screen access controls remain in place.
4. Notification read acknowledgement is awaited before navigation. API list/read requests verify the expected account, pin the initiating credential, validate recipient-bound response rows and discard late results after credential changes. Empty individual read IDs cannot silently become mark-all operations.
5. Both providers retry a current-scoped pending disable before reading registration state. Automatic refresh only runs for a stored registered state, with permission prompts disabled. Removal failure, account change, stopped runtime and absent/denied/unavailable/error state cannot silently re-enable notifications.
6. Duplicate responses remain deduplicated, failed lookups/read updates remain retryable, and completion of an older response does not clear a newer native cached response. Invalid envelopes are ignored without listener exceptions. Cleanup returns without waiting for restore I/O.
7. API CUID notification identifiers are supported alongside Supabase UUID identifiers. This does not expand arbitrary entity IDs into routes or remove existing route-level validation.

## Verification

Final selected scan: `tmp/master-scan/2026-09-27T18-34-23-866Z-43e46355/results.json`.

| Check | Result |
| --- | --- |
| New alternative-provider recipient/runtime suite | 49/49 PASS |
| Supabase notification boundary suite | 45/45 PASS, including six new cases |
| Notification read-state suite | 16/16 PASS |
| Push registration/account suite | 55/55 PASS |
| Native installation/migration suite | 92/92 PASS |
| Environment/account isolation suite | 85/85 PASS |
| Combined focused push cases | 342/342 PASS; 55 added in this delivery |
| Selected scan groups | 27/27 PASS; 200 other registered groups not run |
| TypeScript/lint | No errors; two existing draft-cleanup effect warnings remain |
| Normal web/iOS/Android export | PASS; `tmp/push-recipient-final-export-2026-09-27/metadata.json` |

Final bundle identities:

- Web: `entry-603db1d544fde81e3b739cc8a094641b.js`.
- iOS: `entry-a92dfa8823907b01749bfa929e919010.hbc`.
- Android: `entry-b5b8255aeda90171bc1af4091d7c2001.hbc`.

Exports explicitly disabled E2E authentication with `EXPO_PUBLIC_ENABLE_E2E_AUTH=false`. Sentry organization/project configuration warnings remain. The two existing lint warnings are `OnboardingDraftCleanup.tsx:32` and `RegistrationDraftCleanup.tsx:35`; neither component changed in this delivery.

The new suite is included in the existing `push_contract` scan. It uses actual application source with fabricated identities, controlled authentication/storage and native response fixtures. No real notification was sent, no production row changed, and no server authorization or physical-device behavior is proven by these checks. No new browser screenshot acceptance is claimed for this nonvisual change.

## Remaining Release Gates

1. **Alternative-API sender contract remains incompatible.** Read-only inspection of `apps/api/src/lib/expo-push.ts` confirms that it sends type/entity fields but no notification ID or recipient ID. Such unbound messages are now refused by the app. Before enabling that sender, add validated persisted notification/recipient identity, generic privacy-preserving notification content, and provider receipt/ownership acceptance in a separate backend scope. No backend change was made here.
2. **Background OS presentation is not controlled by this foreground handler.** The existing alternative sender still puts its supplied title/body into the remote payload. This client patch cannot retroactively sanitize notifications already delivered or prevent all operating-system background display. Real sender/privacy and revocation acceptance remains necessary before activation.
3. **API lookup is bounded.** The existing server supports only a visible notification list with a maximum of 100 rows, not an owned single-record endpoint or pagination for this operation. A push whose row cannot be established from that list is not opened or marked read and is retained. Future older-item support must use an authorized backend lookup, never payload fallback.
4. **Entity routing remains conservative.** CUID notification IDs can be verified; current detailed destination routes still use their existing identifier rules. Unsupported entity identifiers safely fall back to the notifications page. Full alternative-provider route parity is not established by notification-ID support.
5. Add explicit ownership-aware recovery for old unbound, damaged or contradictory push metadata/installation records. Existing legacy storage remains untouched; no blind reset, namespace adoption or remote registration revocation occurred.
6. Validate real two-account/provider ownership, blocked/deleted targets, duplicate delivery, receipt acknowledgement, permission revocation, cold start, interrupted resume, offline recovery and foreground/background behavior on signed iOS/Android builds. Local exports are not signed binaries or physical acceptance.
7. Continue the [three-part plan](../PLAN.md#execution), including iOS private event-cover backup exclusion, encrypted sensitive drafts, two existing lint warnings, Sentry configuration and broader app/admin acceptance.

No claim is made that priority 1 is complete end to end, that all registered scan groups ran, or that the app is ready to publish.

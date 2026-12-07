# Membership Account Isolation and Premium Follow-up

Date: 2026-09-12. Scope: local active Expo application, regression tests and documentation.

The previous report identified the shared native purchase identity as an investigation candidate. Isolated tests now reproduce the client races below. These are confirmed local defects, not evidence that real customers were charged incorrectly. This report does not claim that all alleged remaining bugs have been found.

## Corrections

| Area | Confirmed problem | Correction |
| --- | --- | --- |
| Membership and receipts | A stale caller ID was ignored, allowing the newly signed-in account's data to populate an older account request. Pending responses also survived account switches. | Verify the requested account against verified Auth and the current local session before querying and before returning. |
| Native SDK configuration | Concurrent requests could configure the singleton twice, or log into a different SDK account while a purchase was still open. | One ordered queue owns configuration, login, offerings, purchase, restore and logout. SDK identity must match the requested account. |
| Identity-change timing | The app account could change while the SDK was checking its configuration or identity. | Revalidate immediately before configure/login and before opening native checkout. |
| Logout | Logout could change native identity under a purchase sheet; pending or newly queued actions could resume after disconnection. | Invalidate pending work synchronously, reject new work during disconnection and defer SDK logout until an already-open store action finishes. Queue failures do not poison later requests. |
| Purchase completion | A store completion or server-verification read could report the next account's membership as the result of the original purchase. | Discard stale store results and bind each server-verification read to the original account. Membership activation still comes from the server. |
| Premium mutation handlers | Late results/errors could update a different screen account and write to the wrong query key. | Carry the originating account in mutation variables, check it before callbacks, and update only that account's cache. Refresh its receipt query after success. |
| Restore availability | Restore depended on sale product IDs, loaded offerings and currently active sale plans. | Restore requires the enabled provider and native SDK key, but not a working sale catalog. Global payment/provider gates remain in place. |
| Cancellation message | Cancelling a checkout claimed that the account's membership had been cancelled. | Corrected the message in English and Sorani: checkout cancellation does not change the membership. |

Additional scoped polish: the Premium animation loop now stops on unmount, and purchase status is reset when the screen account changes. These are not counted as independently reproduced race defects.

## Verification

- `scripts/membership-account-safety-check.cjs`: **24 passing isolated cases**, including controlled async races, stale response handling, failed-request recovery, restore without sale metadata, UI callbacks and disabled-provider gates. New failing cases were run before their fixes.
- The behavior suite is called by `active-app-payment-integrity-check.cjs`, so it runs in the default master scan and in `pnpm app:check` / GitHub CI. No new credentials or live accounts are needed.
- The existing Supabase source contract was updated to inspect the shared account helper, including both Auth and local-session checks; the payment-receipt query remains account-filtered. The original inline-only assertion failed during the first scan and was not suppressed.
- Final local scan: **71 PASS**, zero ERROR/FINDING/TIMEOUT; **34 non-local stages not run**. Report: `tmp/master-scan/2026-09-12T12-37-40-501Z-9233af6f/results.json`. This includes Expo TypeScript/lint, translation coverage, admin guards, security boundaries and artifact checks.
- An earlier sandbox-only attempt could not start child processes (`EPERM`). The permitted rerun initially reported 70 passes and the one stale source assertion, then the final run passed all 71 stages.
- Fresh isolated Expo web export passed with 3,966 modules. Premium browser checks passed at 390x844 (four scenarios), 360x800 Sorani RTL (one layout scenario) and 1280x900 (one layout scenario). **Six selected scenario runs** passed; the complete browser suite was not rerun.
- Screenshots were visually inspected under `tmp/premium-browser/`. The new browser regression checks nonblank content, uncaught page errors, disabled web payment controls, button bounds and overlap.
- Existing local preview `http://127.0.0.1:8098/welcome` returned HTTP 200 and rendered without uncaught page errors in an isolated browser.

## Remaining Gates

- These fixtures model the JavaScript client and native SDK contract, not StoreKit, Google Play Billing, RevenueCat transfer policy, provider webhooks or PostgreSQL/RLS execution. Physical-device purchase/restore/account-switch acceptance remains required before enabling payments.
- The serialization is local to one running app instance. Multi-device store-account transfers and server entitlement ordering still need provider sandbox verification.
- An already-open native store sheet cannot be cancelled by this JavaScript queue. The SDK keeps the original account until that operation settles; app logout may wait for it. Test cancellation and dismissal on signed iOS/Android builds.
- No changes to backend code, migrations, deployed functions, database rows, admin accounts, MFA, payment flags or provider settings. No purchase, publication, commit or push was performed in this round.
- The previously successful GitHub run for commit `69f65838` predates these local changes. A future commit still needs its own remote CI result.
- Production parity, physical-device QA, real email/push/payment delivery and operator/provider release tasks are now tracked in [PLAN.md](../PLAN.md).

## SDK References

RevenueCat documents the project-scoped shared customer identity and the effects of SDK login/logout in [Identifying Customers](https://www.revenuecat.com/docs/customers/identifying-customers). Restore is a separate customer-entitlement operation in [Restoring Purchases](https://www.revenuecat.com/docs/getting-started/restoring-purchases). The application keeps server-authoritative activation; these references do not establish live provider acceptance.

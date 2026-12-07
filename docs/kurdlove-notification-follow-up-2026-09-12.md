# Notification Account, Read State and UI Follow-up

Date: 2026-09-12. Local source changes only; no commit, push, deployment, provider activation or production-data change in this round. Earlier uncommitted membership work is preserved. The single existing admin account is unchanged.

## Confirmed defects addressed

1. Notification reads ignored the caller's account ID. They could return the newly signed-in account's data to an older request. Reads now verify the initiating account, check the current session after the verified-user lookup, and reject responses after an account switch.
2. Read actions also ignored their initiating account. Mark-all and single-notification updates are now account-bound. Already-read timestamps and deleted notifications are not rewritten.
3. Push ownership checks could finish for an old account. Account identity is checked through ownership lookup, read acknowledgement and final navigation; unverified live notification IDs cannot open entity destinations.
4. Initial-response delivery and listener delivery could open the same push twice. A bounded, per-runtime response map deduplicates concurrent and completed responses, while failed attempts remain retryable.
5. Native startup/clear failures could leak a registered listener. Startup I/O no longer blocks returning cleanup. Cleanup cancels pending navigation and is idempotent; native response errors are contained.
6. Screen mutation callbacks used the latest render's account and could repopulate cleared caches or display stale errors. Every request now carries an account scope. Late callbacks are ignored after account changes or unmount, and every settled mutation releases its own pending state.
7. Older read-response snapshots could undo newer read flags. Successful acknowledgements merge into the current cache rather than replacing its rows, followed by targeted invalidation.
8. Local notification writes could overwrite another account's storage, undo earlier read flags or remove newly arrived rows. A shared write queue serializes read-modify-write operations and recovers after storage errors; read actions modify stored rows instead of replacing them with stale screen snapshots.
9. Eleven-day-old notifications matched the substring for one day, and recent notifications from before midnight appeared under Today. Live notifications retain their creation timestamp; grouping uses local calendar boundaries. Legacy relative-label fallback uses exact patterns.
10. Missing/invalid destinations could push the notifications page onto itself. The fallback now navigates to the existing notifications route. The isolated browser test reproduced duplicate screen elements before this correction.
11. The mobile header squeezed the brand, title, counter and actions into one row. The title now has its own row, controls keep their tap sizes, and RTL notification spacing uses logical start/end properties. Row animations stop on unmount.
12. The Sorani browser screenshot exposed English notification action text despite a green source-catalog check. Twelve fixed action phrases plus the service-contact pattern and notification accessibility description now translate. Actor names and service titles are preserved. Event/review/contact actor-name extraction also recognizes their actual backend templates.

No SQL, RLS, migrations, deployed functions, auth configuration or provider flags were changed. These client checks supplement, not replace, server authorization.

## Verification

- 24 cases in `scripts/notification-boundary-behavior-check.cjs` pass against the actual notification API, native runtime, navigation, visibility and worker-content function with isolated auth/database/Expo fixtures.
- 16 cases in `scripts/notification-read-state-check.cjs` pass against actual local storage functions, extracted screen mutation/grouping code and the real translation runtime. The phrase test covers all twelve fixed notification actions, not just one example.
- Both suites run through the existing `active-app:push-check` gate used by `app:check` and CI. They do not send notifications or exercise deployed RLS.
- The new strict browser scenario seeds three isolated notifications and checks individual reads, mark-all, persistence after reload, unread filtering, layout bounds and Sorani text/accessibility. Unlike the older empty-state smoke, it requires actual rows and successful storage changes.
- Nine selected notification browser scenario runs pass: three each at 390x844 English, 360x800 Sorani RTL and 1280x900 English. All use the fresh final web export; 76 unrelated scenarios per run were intentionally not selected.
- Screenshots were inspected at `tmp/notifications-browser/390x844-en/notifications.png`, `tmp/notifications-browser/360x800-ckb/notifications.png` and `tmp/notifications-browser/1280x900-en/notifications.png`. Sorani action text is visible, actor names are preserved and the header no longer overlaps.
- The generated active-user translation catalog reports 3,088 visible sources and zero missing translations. The additional runtime phrase assertions are needed because catalog coverage alone did not catch the notification suffixes.
- The final default local master scan passes all 71 stages; 34 non-local stages were not run. Evidence: `tmp/master-scan/2026-09-12T13-18-25-416Z-5d3ec27a/results.json` and `summary.md`. This run started after the final export completed and includes passing artifact, translation, notification behavior, TypeScript and lint checks.
- `git -c core.whitespace=cr-at-eol diff --check` passes. These results cover the working tree, not a new remote CI run.

The first broad pass returned 70 PASS / 1 ERROR because an auth-message fragment was unclassified by the translation review; the fragment was replaced by one fully translated message. A later pass encountered an incomplete web artifact while the export was rebuilding. The completed artifact independently passed with no pattern findings. Neither intermediate failure was hidden or treated as a passing scan.

## Remaining work

- Follow-up: account-bound native device registration/removal, concurrent installation-ID creation and foreground recipient filtering are now addressed in the [push registration and settings follow-up](kurdlove-push-registration-follow-up-2026-09-12.md). Consult that report for newer verification and remaining limitations.
- Subsequent work: the [push handoff and retry follow-up](kurdlove-push-handoff-retry-2026-09-12.md) implements the client handoff after sign-in, with verified-account/readiness and native-cache fixtures. Native launch acceptance remains separate.
- Native notification delivery, badges, permission changes, background/cold-start navigation, screen readers, large text and animations still need signed iOS/Android device acceptance. No real remote push was sent here.
- Shared local-storage serialization is within one JavaScript runtime; simultaneous independent browser-tab writes are not proven safe by the queue tests.
- Existing release gates remain: provider purchase/push/email acceptance, physical devices, production migration/function parity, human Sorani review and final release approval. The older successful GitHub run does not cover these uncommitted changes.

## Reference contracts

- [Expo notification responses and listener lifecycle](https://docs.expo.dev/versions/latest/sdk/notifications/): initial responses, response listeners and cleanup are separate APIs. Local code and behavior tests determine the fixes above.
- [TanStack mutation callbacks](https://tanstack.com/query/latest/docs/framework/react/guides/mutations): per-call callbacks on consecutive mutations differ from hook-level callbacks, which is why per-item cleanup now belongs to the mutation options.

This follow-up is not a claim that the whole app is bug-free or ready for publication.

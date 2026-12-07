# Package 83: durable story replies

Date: 25 September 2026. Scope: frontend message/draft lifecycle only.
Part 1 remains open. This is not release approval or physical-device acceptance.

## Implemented

- Story text uses the existing persistent chat-draft controller, separated by mode, owner, recipient and story context. Navigating away no longer deliberately resets the text.
- Draft generation and send identity are persisted before delivery. Live replies use the existing project-bound outbox; local/demo replies use the existing local send journal.
- A known response is durably acknowledged even if the initiating foreground lifetime ended, provided its account/screen guard remains valid. A current foreground recovery settles confirmed attempts without another delivery.
- An unknown result remains pending with its original ID. The story viewer does not automatically deliver unresolved attempts on mount. A deliberate retry reuses the saved ID. The ordinary chat outbox keeps its existing replay behavior.
- A newer draft is never cleared by an older reply. A deliberately typed new identical reply receives a new generation and identity.
- Late results cannot update another account/story. Failed reads/writes preserve data and expose a compact retry state. The existing unsaved-change guard protects pending draft writes and failed saving; its discard bypass resets when the story scope changes.
- Story drafts use supported chat-route fields, so the account draft library, exact-record validation, recovery export and acknowledged account-draft deletion work without a second storage system. A saved reply can be continued in its original chat context even after its story expires.
- Input remains editable during delivery. Confirmed delivery is not reported as failed merely because cache refresh failed.

## Verification

All of these focused source checks passed with injected storage/transport and, where relevant, fresh JavaScript runtime simulation. They do not establish real server idempotency or native filesystem behavior.

| Check | Cases |
| --- | ---: |
| Story reply recovery (new) | 36 |
| Message sending/foreground (includes two new cache cases) | 46 |
| Creation draft navigation (includes new story-scope reset case) | 67 |
| Chat voice/text safety | 43 |
| Local chat storage/cache | 28 |
| Chat outbox/draft recovery | 36 |
| Local send/draft recovery | 46 |
| Account draft library | 32 |
| Chat draft deletion | 42 |
| Chat draft data export | 39 |
| Chat image/account safety | 61 |
| Chat send finalization | 29 |
| Chat composer retry | 23 |
| Local send restart | 32 |
| Message foreground | 57 |
| Outbox project isolation | 31 |
| Outbox corruption/recovery | 38 |
| Total | 686 |

Additional checks: TypeScript, lint of changed runtime files, implementation integrity, 78-function Supabase surface check, production frontend environment rules, 344 package scripts across ten packages, scanner-runner regression tests, source syntax and whitespace.

Language checks: 3,188 registered user-visible strings, zero missing Sorani translations; 237 dynamic coverage cases, active-review classification and twelve font contracts pass. This is catalog coverage, not linguistic or physical typography approval.

### Browser evidence

The ordinary authenticated API build uses an isolated local mock server. E2E auth bypass is disabled. No real account or production data is used.

Four selected scenarios pass at each of EN 390x844, EN 360x800 and CKB/RTL 360x800 (12 scenario runs):

1. Story draft restored after close/reopen, retained after a failed response, and retried with the same ID after reload.
2. Story acknowledgement received during background/return, tested with return both before and after the response; newer typing survives and each reply has one delivery call.
3. Broken draft preserved, send disabled, explicit retry shown, and restored readable storage can be reloaded.
4. Existing chat foreground/acknowledgement flow still passes.

Screenshots are under `rork-2026-main/expo/.tmp/story-reply-recovery/{en-390x844,en-360x800,ckb-360x800}/`. Inspected images include restored draft and narrow RTL storage-error states. No horizontal overflow was found by the selected checks. These are browser viewports, not emulated native keyboards, safe areas or OS permission dialogs.

### Diagnostic builds

Final web/iOS/Android JavaScript export passed in `tmp/story-reply-recovery-final`. A second incremental export included the final cache-confirmation change; the final bundles were inspected for that branch, the story draft scope and project-bound outbox. They exclude the mock API address and E2E auth-state bypass marker.

- Web: `entry-a7ebb12091d540d76527d2d4c3a66008.js`
- iOS: `entry-8d31cf3a40c3929e2f7d2b152d582e8d.js`
- Android: `entry-5f34a5b385abd732fdfc3c5810f92455.js`

These are unsigned `--no-bytecode` diagnostics, not installable or store-submittable builds. The existing missing Sentry organization/project configuration remains open.

## Remaining boundaries

- Next: native camera/library/permission dialogs and audio interruption lifetimes, without rejecting legitimate picker returns. Already-started image/voice delivery needs its own acknowledgement handling.
- Exact sender/recipient/payload/attempt acknowledgement validation and actual idempotency for Supabase, synthetic and alternate API transports still require separate work and staging verification. Reusing an ID is not proof of exactly-once delivery.
- Drafts, copies and deletion markers inherit the existing account/mode scope and are not yet project-isolated. Live outbox entries are project-isolated. Legacy projectless queues remain preserved and blocked, not migrated blindly.
- Full account cleanup/retention for outboxes and local-send journals, cross-runtime storage concurrency, oversized archives and unknown/corrupt active-record reconciliation remain open. External exported files cannot be erased by app-local account deletion.
- Local request corruption/concurrency, partial conversation acceptance, pagination/strict row validation, image ownership, broader mobile/Sorani polish, admin acceptance and the final full scan are not completed by this package.
- No physical process-death test, live two-account staging flow, signed native build, remote CI run, backend/migration/configuration change, commit/push or publication was performed.

# KurdLove: local message-request storage and recovery

Date: 25 September 2026. Package 86. Local/demo client behavior only.

## Implemented

- Strict whole-record validation replaces silent filtering and empty-list fallback.
  Malformed JSON, invalid rows, conflicting duplicate IDs, malformed resolutions,
  unsupported versions and invalid ownership metadata fail without overwriting the
  original bytes. A missing key is the only automatic empty-store case.
- Reads and decisions share one queue within the running app. A targeted decision
  reads current storage rather than replacing one owner's list with a stale UI
  snapshot. Other requests, owners, unowned legacy records and unknown metadata
  are preserved. The unused whole-list replacement export was removed.
- A versioned prepared decision is saved before changing the separate chat record.
  Acceptance stores the exact message identity and timestamp. A restart or lost
  acknowledgement can resume that decision without regenerating the timestamp or
  adding another matching message. Declines use the same explicit decision flow.
- Acceptance checks the actual stored message returned by the thread operation
  before completing. Filtered or contradictory messages cannot falsely complete a
  request. Existing confirmed messages keep their ordering and read state.
- Legacy partial acceptance can reuse an exact existing `accepted-<request-id>`
  message. Conflicting content is preserved and blocked; a saved acceptance cannot
  be silently reversed into a decline.
- Account/focus/foreground validity is checked while waiting for queues, after
  reads and before/after writes. The local thread writer accepts an optional
  operation guard; existing callers keep their previous behavior. Writes already
  committed during interruption remain recoverable, not silently rolled back.
- Requests with a prepared decision show a finish action and disable the opposite
  action. Read failures show explicit feedback and retry, not a misleading empty
  state. Cached rows are hidden while the current read has failed. The inbox link
  does not claim a zero request count while requests are loading or unreadable.
- Local request reads use deliberate retry rather than repeatedly retrying a
  damaged local record automatically. The live transport is unchanged.
- Local hidden/blocked requesters now follow the existing visibility preferences.
  Successful acceptance invalidates the thread/conversation cache rather than
  replacing it with a potentially older message snapshot.
- Five new user-visible messages have Sorani translations. Error feedback uses the
  existing destructive color, with accessible retry and action state.

## Verification

The new `scripts/local-message-request-storage-check.cjs` runs 70 passing checks
against the actual storage modules and selected screen callbacks. It covers
invalid records, legacy shapes, multiple owners, concurrent decisions, stale
selections, interrupted writes before/after persistence, restart, lost replies,
legacy partial acceptance and late account/focus departure. Network access is
forbidden inside the isolated fixture. The check is registered in package scripts
and the local quality group of the master-scan runner.

674 focused checks pass: 70 new cases and 604 selected regressions for local chat storage, live request actions, message
acknowledgements, foreground handling, story replies, chat draft/outbox recovery
and native media lifecycle. These are focused checks, not a fresh full master scan.

Nine final-source Playwright scenario runs pass: three scenarios at EN 390x844,
EN 360x800 and CKB 360x800. Each matrix entry checks malformed-data preservation,
acceptance recovery and decline recovery. Acceptance covers failures before the
message write, after the message write and before final request completion.
Reload restores the prepared decision; retry stores only one accepted message,
preserves the original timestamp and leaves another owner's request unchanged.

Screenshots are in
`rork-2026-main/expo/.tmp/local-message-requests/{en-390x844,en-360x800,ckb-360x800}`.
The narrow English unreadable-state and Sorani acceptance-recovery images were
visually inspected. Text and controls fit; the narrow RTL finish label wraps inside
its button. Horizontal-overflow and untranslated-UI checks pass. This is browser
verification, not physical OS, keyboard, screen-reader or native-storage acceptance.

TypeScript and targeted ESLint pass. Script registration validates 347 scripts
across 10 packages. Implementation integrity, runner self-tests, translation
inventory/portability, dynamic language coverage, active-source review and the
12 font-contract checks pass. The language inventory reports 734 files, 3,197
registered user-visible sources, 3,303 active unique sources, 408 dynamic patterns,
2,619 manual Sorani sources and zero missing catalog entries. Human proofreading
is still required.

### Diagnostic exports

Final exports in `tmp/local-message-request-storage-final`:

| Platform | Entry bundle |
| --- | --- |
| Web | `entry-1eaa6a761e4a4414682f0883deb1bd5e.js` |
| iOS | `entry-4bb4280ddefd83b1cd16f661e36ec0e7.js` |
| Android | `entry-59f3a00851941ed9d7e775d690c8977a.js` |

All three contain the new request-storage feedback and completion controls, and
none contains the mock API endpoint or fixture access-state marker. These are
unsigned JavaScript diagnostics, not signed installable apps. The separate Expo
`dist` directory is a local-fixture browser build and must not be published.
The existing Sentry organization/project configuration warning remains open.

The normal, authentication-required local preview is running at
`http://localhost:8098/welcome`. A separate clean browser visit returned HTTP 200,
rendered the welcome controls and recorded no page errors. Its screenshot was
checked after the entrance animation completed. Demo/E2E access is disabled in
this preview; the URL is for this PC, not a public mobile-testing link.

### Corrections during verification

The first TypeScript run identified a union-type annotation in legacy parsing;
the explicit state type fixes it. The first browser run passed acceptance/decline
but its recovery-button test raced an automatic local retry. Local reads now use
explicit retry, the test waits for the retry to settle, and all nine final runs
pass. Sandbox access to an existing diagnostic directory/generated CSV required
an approved local rerun; those checks then passed. No safeguards were disabled.

## Remaining boundaries

- This queue coordinates one JavaScript runtime, not multiple browser tabs,
  processes or devices. There is no cross-record filesystem transaction; the
  prepared decision makes partial persistence recoverable after explicit retry.
- Completed decision records are retained locally to prevent contradictory
  retries. Data minimization, retention/expiry, account-deletion cleanup and
  project isolation for these local/demo records need a separate coordinated
  lifecycle change. They must not be silently discarded or advertised as erased.
- Unowned legacy records remain unowned. Damaged records have a safe read error,
  not a repair/export/delete workflow. Such recovery remains open.
- Legacy acceptance whose exact original message is missing or contradictory
  cannot be assumed complete. Filtered QA messages cannot complete acceptance.
- Other thread readers still have broader validation/deduplication boundaries.
  Full message-list row validation and pagination are the next local review.
- Live AI/API receipt/idempotency gaps from package 85, live request transaction
  recovery, older queues, shared media ownership, wider app/admin acceptance,
  staging and physical testing remain open. Part 1 is not complete.

No backend, provider, real account or production data was changed. No commit,
push, signed build, deployment or publication was performed.

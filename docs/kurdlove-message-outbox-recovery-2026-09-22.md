# KurdLove: message outbox recovery

Package 57, 22 September 2026. Focused local verification; Part 1 remains open.

## Fixed

- Invalid JSON, unsupported versions, malformed messages and wrong-owner rows no longer silently erase or overwrite pending messages. Load, prepare and acknowledge stop without changing unreadable data.
- Persisted payloads are checked against their recipient and fingerprint. Duplicate message IDs cannot acknowledge multiple entries accidentally.
- Legacy migration separates parsing from storage operations. Read/write/removal failures propagate without deleting the original pending record.
- Clearing the last item retains an empty v2 marker. A legacy record left by an interrupted cleanup cannot reappear as an unsent message after restart.
- The current chat displays a translated notice for unreadable pending data. A departed screen does not display the notice.
- Added fault-injection and concurrency regression tests to the package scripts and master runner. Existing same-runtime serialization is preserved, not replaced.

## Fresh checks

| Check | Result |
| --- | --- |
| Outbox recovery behavior | 38 passed |
| Account isolation behavior | 11 passed |
| Chat image/account behavior | 61 passed |
| Voice/text/story behavior | 43 passed |
| Focused total | 153 passed |
| Active TypeScript and Expo lint | Passed |
| Write-concurrency markers/pure queue cases | Passed; not server concurrency proof |
| Implementation integrity | Passed |
| Active Sorani coverage and source review | Passed; 3,121 visible sources, zero missing in measured catalog |
| Package script integrity | Passed; 319 scripts across 10 packages |
| Master scan runner self-test | Passed; full scan not run |
| Web/iOS/Android JavaScript exports | Passed |

Local debug exports (no bytecode): `tmp/message-outbox-recovery-final`.

- Web entry: `86105026942408f04c793d7c43d7f4d0`
- iOS entry: `99cd9f9ee35a9b3387d195f85e83d69a`
- Android entry: `82858bc86c16a1aef310956c5a36c8e9`

Sentry organization/project warning remains. These are not signed native builds.

## Boundaries and next work

- Unreadable data deliberately blocks that conversation's outbox; no automatic deletion, repair or new identity is used. Explicit inspection/reconciliation UX remains to be built.
- An empty v2 marker is authoritative even when an old legacy record remains. Automatic marker removal is unsafe until legacy cleanup/ownership can be proven. This patch does not delete retained legacy data in the background.
- Tests use the actual module with injected in-memory storage and simulated failures in one JavaScript runtime. They do not establish atomicity between multiple tabs/processes or physical-device storage durability.
- Same-ID retries still depend on backend idempotency. This package does not change or newly verify the backend.
- Live composer drafts, ambiguous story-reply recovery, local message-cache races, transferred-image ownership, native microphone behavior and Parts 2/3 remain open.
- No browser/physical acceptance, full master scan, backend/provider mutation, commit, push or publication in this package.

See [the controlling three-part plan](../PLAN.md#execution).

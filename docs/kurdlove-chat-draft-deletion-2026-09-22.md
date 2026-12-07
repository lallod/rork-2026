# KurdLove: chat draft deletion lifecycle

Package 61, 22 September 2026. Part 1 remains open. No production account operations.

## Changes

- The existing live account-deletion flow captures draft ownership before its network request and invokes cleanup only after validating the deletion receipt. Both existing auth providers use the integration. Logout and local deletion requests do not erase these drafts.
- A separate durable deletion marker prevents a late payload write from undoing deletion intent. It is written before waiting for older queued writes. Same-runtime retirement hides subscribed composer text immediately and blocks later ready/error updates from re-enabling it.
- Owned payload keys are enumerated by their canonical mode/account/recipient/context identity. Other accounts, local-mode drafts and unidentifiable keys are not blindly erased. Corrupt payloads with proven owned keys can be removed after confirmed deletion.
- Failed cleanup remains pending in the existing anonymous device-cleanup status. Startup, foreground and manual retry use the existing recovery coordinator. Accepted server deletion still signs out after the existing bounded wait even if local storage hangs.
- Valid durable markers block future draft reads/writes after a simulated restart. Malformed markers fail closed; they do not authorize deletion.
- The interaction test runner now fails an explicit non-sharded selection that runs no tests, instead of reporting a misleading pass.

## Evidence

- 42 new actual-source deletion checks pass: scope isolation, corrupt data, write/remove failures, lost acknowledgements, delayed writes, simulated separate runtimes, restart discovery, re-entrant hydration notifications, auth receipt validation, account changes, ordinary logout and hung cleanup.
- Related tests pass: draft persistence 27, composer retry 23, cleanup status 31, account deletion receipts 50, auth mutation safety 63, event deletion/root recovery 51, story deletion 31, verification deletion 45, remaining-work account probes 26. Total focused checks: 389.
- TypeScript and lint pass. Implementation integrity, package scripts (323), master-runner self-tests and active Sorani coverage/classification pass. No new untranslated user-facing copy was added.
- Cleanup notice component verification passes in 8 combinations: English/Sorani, light/dark, 320/390 widths, with retry behavior, safe-area placement, zero network requests and zero browser errors. This is component verification with injected state, not live server acceptance.
- Both full browser fixture flows pass at 390x844 and 360x800 after a fresh cache-cleared test build: persistence/error recovery and startup deletion cleanup with another owner's data retained. Screenshots are under `rork-2026-main/expo/.tmp/chat-draft-deletion/` and `chat-draft-persistence/`.
- An invalid explicit test selection now returns exit 1, as verified with a nonexistent fixture name. The initial comma-separated selection ran zero cases and was not counted as verification.
- Switching test/production environment flags without clearing Metro reused the wrong auth configuration in an intermediate build. Final browser evidence uses a cache-cleared fixture export; the final production export is separately cache-cleared. Neither intermediate output was published.
- Final cache-cleared production-mode JavaScript exports pass for all three platforms, with auth required and demo/E2E auth disabled. Output: `tmp/chat-draft-deletion-final`. Entry IDs: web `78120a1e43734507b073d81b146fc976`, iOS `06ca959c7f742964197bbf5c34a366fa`, Android `cbdf86aee9037c5c72151d91441390bc`. The separate browser fixture entry is `09d2330f5e7c5491fb70845aa58c4319`.
- Production environment policy and final whitespace/syntax checks pass. The existing Sentry warning is not treated as configured monitoring.
- Compiled web output was also checked: the `kurdlove_access_state` test-auth storage hook is absent from the final production bundle and present in the separate fixture bundle.

## Boundaries and next work

- If the initial deletion-marker write itself fails and the process is killed before retry, this change cannot promise durable knowledge of the accepted deletion. The in-memory retirement remains effective only for that runtime. Authoritative reconciliation after such an interruption remains open.
- Separate-runtime tests simulate delayed storage operations; they are not physical multi-device or OS process-death acceptance. A terminated old writer may leave bytes until marker-driven maintenance runs.
- Existing draft identity is mode/account based, not project based. Multi-project installation isolation, encryption/retention policy and an explicit conflict/corruption recovery interface remain open. Unknown keys are preserved rather than guessed to belong to an account.
- Live story reply attempt journaling, durable local send-attempt IDs, and outbox acknowledgement/draft-clear reconciliation are not completed here.
- Sentry organization/project warning remains. Native exports are JavaScript bundle checks, not signed installable app builds.
- No backend changes, real account deletions, commit/push or publication. No complete master scan or physical-device approval is claimed.

Next: durable send-attempt recovery and explicit draft recovery choices, followed by remaining Part 1 image ownership checks.

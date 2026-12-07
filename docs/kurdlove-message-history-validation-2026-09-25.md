# Package 88: validated server history and inbox handoff

Date: 2026-09-25. Focused local verification, not release acceptance.

## Changes

- Supabase, disclosed AI and alternative API history rows are validated before lossy mapping. Missing/invalid text, identity, dates, message types, media/share field shapes, deleted rows and repeated IDs are rejected instead of being displayed as ordinary messages.
- Ordinary history requires the exact two conversation participants. Recipient lookup is restricted to the initiating account's memberships. Raw rows must belong to that conversation and one of its participants before private media resolution starts.
- AI history must identify the initiating sender, requested synthetic recipient and matching `ai-chat` conversation. Both existing RPC envelopes and bare-row representations are supported.
- Alternative API participant aliases are checked and normalized before rendering. A different sender/recipient pair is rejected.
- Receipt rows must reference loaded messages and one of the exact participants, with a valid timestamp and unique message/reader pair. A sender's own receipt does not mark their outgoing message read.
- Copied history rows are sorted by timestamp with an ID tie-break, without mutating transport arrays.
- Chat history does not automatically retry/poll while in an error state. Manual retry remains available; successful visible/foreground chats keep their five-second polling. This avoids repeatedly replacing the error feedback while the user is reading it.
- Local text/image/voice writes invalidate the local inbox after persistence, including when later receipt cleanup fails. Recovery no longer invalidates the live inbox by mistake. Confirmed story replies refresh the correct inbox in both modes.
- The mounted local inbox rereads when it regains focus. Cache refresh failure cannot undo a stored message or make a successful story reply appear unsent. Departed-account effects stay guarded.

No backend, migration, account, production data or deployment was changed. Nothing was committed or pushed.

## Verification

- 169 new actual-source checks: 140 history validation cases and 29 inbox handoff cases.
- 655 selected regressions: account-bound history 89; local list validation 69; read receipts 57; image/account safety 61; send finalization 29; composer retry 23; local restart 32; story reply recovery 36; automatic refresh 2; send foreground 46; local legacy recovery 37; local draft recovery 46; voice/text safety 43; local storage safety 28; history foreground 57.
- Total: 824 focused checks passed. These use isolated transports/storage and do not certify deployed database policies.
- Nine local browser runs passed: mounted inbox return after sending and both unreadable-storage regression scenarios at English 390x844, English 360x800 and Sorani 360x800.
- Twelve server-history browser runs passed against a local mock API with normal account restoration: authenticated history, malformed rows, foreign participants and duplicate IDs at the same three language/size configurations. These were rerun after the polling adjustment.
- Browser assertions cover rejected content remaining hidden, retained draft text, explicit retry/recovery, 44px retry target, no horizontal overflow and same-document return to a refreshed inbox. Narrow Sorani error and inbox screenshots were visually inspected.
- Evidence directories: `rork-2026-main/expo/.tmp/message-history-validation/`, `.tmp/message-history-account/`, `.tmp/message-inbox-handoff/`, and `.tmp/message-list-validation/`.
- TypeScript and touched-file ESLint passed. Implementation guard, script integrity (350 scripts / 10 packages) and scan-runner regression checks passed. The old receipt guard was updated to require the stricter participant-aware call, not removed.
- Sorani coverage: 3195 active visible sources, zero missing, dynamic coverage and active review passed; 12 font-contract checks passed. Technical shared-field property names remain in the audited inventory but are not translation keys. This is not human linguistic certification.
- Final unsigned diagnostic JavaScript exports passed for web/iOS/Android in `tmp/message-history-validation-final`. Entry hashes: web `69e1f052ff762ab35845e22e95a479e3`, iOS `0d2886eb7cf8507cd65b17ae3f8bfb66`, Android `7d493ad034c3aea7839218eaccdd1425`. Inspected entries contain the history error/retry controls and no mock API endpoint or test-access marker. These are not signed binaries or native device tests.
- The normal authentication-required preview was restarted at `http://localhost:8098/welcome`, with demo/e2e access disabled. Browser verification returned HTTP 200, rendered welcome content, working sign-in navigation and zero page errors. Screenshot: `rork-2026-main/expo/.tmp/package-88-preview.png`.
- Existing missing Sentry organization/project warning remains. The initial live browser attempt used the local/demo auth shortcut and lacked an account identity; the successful reruns use ordinary API account restoration against the isolated mock. A transient detached-element measurement in the browser test was replaced by a retried DOM measurement, preserving the 44px requirement.

`expo/dist` is a test artifact pointing at the mock API. Do not publish it. Build environment changes require a clean Metro cache: an incremental export retained the previous environment and was discarded as test evidence.

## Remaining work

1. Older-message pagination and honest completeness: ordinary history takes at most 200 recent rows; recipient lookup examines at most 80 memberships. The AI RPC returns the first 200 ascending rows, not the most recent 200. Stable cursors, equal timestamps, concurrent inserts and transport capabilities need coordinated treatment. No backend change was made here.
2. Local read state: opening a local thread currently does not persist read markers for incoming rows, so the inbox can retain an unread badge after viewing. Add guarded, serialized marking for only actually loaded incoming IDs; preserve storage on failure and refresh the correct account's inbox.
3. Alternative API GET history marks incoming messages read on the server before limiting returned rows. Client validation cannot undo that side effect. Review this server contract alongside pagination/visibility rules.
4. Validate media metadata/signing responses and shared-preview visibility end to end in staging; this package validates message-row shapes, not the correctness of arbitrary remote media contents or database permissions.
5. Deliberate recovery/export for malformed local threads, project isolation, deletion/retention, separate-runtime coordination and media ownership remain open.
6. Previously documented AI/API acknowledgement/idempotency gaps, signed native builds, native lifecycle/OS behavior, physical devices, broader app/admin acceptance and launch gates remain open.

Part 1 and the overall plan are not complete. No full master scan, exactly-once delivery guarantee, native acceptance or release readiness is claimed.

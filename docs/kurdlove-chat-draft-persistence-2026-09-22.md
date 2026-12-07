# KurdLove: scoped chat text drafts

Package 60, 22 September 2026. Part 1 remains open. Local implementation and focused verification only.

Follow-up: [package 61](kurdlove-chat-draft-deletion-2026-09-22.md) integrates confirmed account-deletion cleanup and retry. The findings and test results below describe package 60 historically; consult the follow-up for current cleanup boundaries.

## Implemented

- Versioned AsyncStorage records preserve edited text when reopening the same account, recipient, data mode and composer context.
- Hydration cannot replace newer typing. Empty saved drafts do not revive route prompts; untouched prompts can still follow language changes.
- Writes are ordered within one JavaScript runtime. Read failures and malformed records preserve stored data. Stale-writer detection prevents tested competing controllers from silently replacing newer text.
- A compact translated error notice and retry action expose read/write failures. Sending and editing wait for initial draft hydration.
- The controller rejects inactive account/screen callbacks through the existing account-lifetime hook. Already queued writes retain their original scope.

## Verification

- 27 new controller/storage checks pass, including failed writes, lost acknowledgements, invalid records, isolation, hydration races and competing writers.
- 285 related focused checks pass: composer retry 23, local chat storage 26, voice/text 43, image/account 61, event visibility 94, outbox recovery 38. Total with new checks: 312.
- Browser fixture flow passes at 390x844 and 360x800: edit, switch recipient, reopen, reload, corrupt stored record, show error, repair/retry, clear and reload. Screenshot test initially failed because its evidence directory was undefined; fixed and both runs passed.
- Restored draft and error screenshots visually checked under `rork-2026-main/expo/.tmp/chat-draft-persistence/`.
- TypeScript, lint, implementation integrity, package-script integrity (322 scripts), master-runner self-tests and active Sorani classification/coverage checked. The internal `typeof` token is excluded only for this controller; the three visible error messages have Sorani translations.
- Production-mode JavaScript exports pass for web, iOS and Android with auth required and demo/E2E auth disabled. These are not signed native install builds. Output: `tmp/chat-draft-persistence-final`.
- Final entry IDs: web `f611c66a3e1d81f52410aab43aa8b590`, iOS `8c21c417e26a3b5c97ccd63e88067e8e`, Android `273080a07dce50c443bb45799f6b8286`.
- Browser checks use a separate local fixture export, not the production export. Sentry organization/project configuration warning remains unresolved.

## Remaining boundaries

- Account-deletion cleanup and retention for this new draft namespace must be integrated and tested before release. Account-scoped access is not the same as removal from device storage. Storage is not encrypted by this controller.
- Drafts restore only when the exact context is reopened. Shared route context is not independently reconstructed and there is no draft browser.
- Pending local attempt IDs and live story reply attempts are not made durable by this change. Outbox acknowledgement and draft clearing are not one atomic operation; an interrupted send/clear can leave old text on disk.
- Corrupt or conflicting records are not automatically discarded. A complete explicit recovery-choice interface remains open; retry alone cannot resolve every conflict.
- Compare-before-write is not an atomic lock across tabs/processes. Only one-runtime ordering and tested stale-writer detection are verified.
- Physical iOS/Android process termination, disk pressure, keyboard and accessibility acceptance remain untested. Automated catalog coverage is not Sorani proofreading or native shaping acceptance.
- No backend/provider changes, publication, commit or push. No full master scan or complete-app approval is claimed.

Next: account-deletion/retention integration, durable send-attempt recovery and explicit draft conflict recovery, followed by the remaining Part 1 image ownership work.

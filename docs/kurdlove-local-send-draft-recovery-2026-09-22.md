# Package 66: Local/demo send acknowledgements and draft recovery

Date: 2026-09-22. Part 1 remains open. No backend changes, publication, commit or push.

## Delivered

- Local text attempts persist the exact account, recipient, context and draft generation before message storage. A new draft with identical words has a different operation identity even if cleanup of the old attempt failed.
- Record successful local message storage in a durable receipt before retiring the draft or releasing its attempt. Confirmation and cleanup reconcile writes whose acknowledgement was lost.
- On conversation mount and foreground return, settle only confirmed receipts. Pending messages are never automatically sent. Newer draft generations are retained.
- Shared image/voice context uses preserve-text receipts, consuming the share without erasing typed text. Unbound attachments receive storage acknowledgements but are not assigned authority over the text draft.
- Recovery and manual sending share an in-flight guard. Account/screen departure prevents later finalization and cleanup; journal mutations serialize per conversation within one runtime.
- Legacy message arrays remain readable; receipt metadata is optional in the existing v1 envelope. Invalid, foreign, duplicate or orphaned receipts are preserved and rejected rather than reset.
- A legacy unbound attempt with the same payload blocks a new bound attempt instead of being guessed into its generation. Explicit legacy recovery remains a follow-up, not a completed migration.

## Verification

- 46 new checks pass using the actual journal, draft controller and screen callbacks. They cover restart, acknowledgement loss, generation separation, text/image/voice finalization, stale screen guards, malformed records and isolation from live-account deletion.
- All 395 prior focused chat checks pass again. Total: 441. An additional 94 local-event visibility checks pass.
- Five local/demo browser flows pass at 390x844 and 360x800: draft persistence/storage feedback, ambiguous local send across reload, automatic completion after failed draft clearing, new identical text after failed cleanup, and one-time sharing across reload. 115 unrelated cases were skipped, not passed.
- Browser fixture bundle: `entry-576616a053d90e300c5383f6b5016c98.js`. New screenshots are under `rork-2026-main/expo/.tmp/local-send-draft-recovery/en-390x844/` and `en-360x800/`: `new-text-before-recovery.png`, `new-text-after-recovery.png`, `two-intentional-messages.png`.
- TypeScript, targeted lint, implementation integrity, frontend production environment, package-script integrity (328 scripts across 10 packages), scan-runner regression checks and whitespace validation pass.
- Translation inventory: 722 files; 3,124 active user-visible sources; 409 dynamic patterns; zero missing translations. Automated coverage is not native font acceptance or human Sorani proofreading.
- Clean diagnostic JavaScript exports pass for web, iOS and Android with required authentication enabled and demo/E2E authentication disabled. Output: `tmp/local-send-draft-recovery-final`. These are not signed installable native builds.
- Final bundles: web `entry-a2bbf5fb5bf1b2d50d4989953f7b7bed.js`, iOS `entry-040436e9e7d79d0b8541c040f11168e1.js`, Android `entry-d44f4af750b2ea627383510e88fbe248.js`. Each includes confirmed local recovery and excludes the fixture-auth storage marker. Sentry organization/project configuration still warns during export.

All new test transport/storage failures are injected; the browser uses synthetic local data. No real messages are sent, no real account is deleted and no native process-death test is claimed. Test-auth browser output must not be published.

## Still Open

1. Explicit recovery UI for old unbound local attempts. New bound sends deliberately refuse an ambiguous same-payload legacy attempt; there is not yet a user-facing migration/retry flow for that case. Unbound attachment retries also retain their content-based identity semantics.
2. Cross-route retrieval/migration between a shared-context draft and a plain conversation. Ambiguous pre-metadata completion records require an explicit decision, not inferred consumption.
3. Cross-runtime/tab coordination, journal retention/project isolation, local/demo data lifecycle and recovery controls for unreadable/conflicting records. Live-account deletion intentionally does not delete local/demo records sharing an owner string.
4. Other drafts/story replies, remaining image ownership work, Sentry organization/project configuration, approved real-backend checks and signed/physical iPhone/Android acceptance.

Next implementation: explicit recovery of older ambiguous local attempts without silently deleting data or duplicating delivery. Part 1 is not complete.

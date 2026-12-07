# Package 69: explicit chat draft repair

Date: 2026-09-22. Part 1 remains open. No backend changes or publication.

## Delivered

- Corrupt or conflicting text drafts in the current chat now offer an explicit review. The user can keep current text, use readable saved text, or start empty. Nothing is preselected or sent automatically.
- Review is read-only. Repair first preserves the exact original stored bytes and current text in an account/mode-scoped local recovery copy. A backup failure cannot replace the active draft.
- Saved text is offered only for the supported record version, matching scope and bounded string text. Broken JSON, foreign scopes and future formats are not guessed.
- Selection is bound to the reviewed bytes, revision and operation ID. Account changes, stale screens, newer edits and intervening storage changes stop unsafe replacement. Lost write acknowledgements are reconciled against exact bytes; retry reuses the same backup and replacement.
- A repaired draft gets a new generation and is text-only. Previous shared context stays consumed. Old send receipts cannot clear the new generation; pending messages are not cancelled by repair.
- Confirmed-send cleanup is deliberately excluded from this repair path. It must not turn previously sent text into a fresh sendable draft.
- Confirmed account deletion includes owned recovery copies through the existing durable cleanup lifecycle. Other accounts and modes are not deleted.
- The compact, scrollable modal uses safe-area spacing and 44-point controls. All new interface strings have Sorani translations; authored text is not translated.

## Verification

- 38 new focused checks pass, covering preview safety, corrupt formats, conflicting versions, backup failures, lost acknowledgements, changed selections, typing races, stale screens, account deletion and the actual chat callback guards.
- 518 existing focused draft/message checks also pass: 556 total. The new 38 were rerun after the final text-selection refactor.
- Final fixture browser: three new flows pass at 390x844, twelve selected flows at 360x800 (three new plus nine regressions), and all three new flows in Sorani at 360x800. Total: 18 selected runs, no failures. Unselected scenarios were skipped, not passed.
- Screenshots: `rork-2026-main/expo/.tmp/chat-draft-repair/{en-390x844,en-360x800,ckb-360x800}/before-repair.png` and `after-repair.png`. English and Sorani 360x800 dialogs were visually inspected. Capture now waits for the modal fade to finish rather than capturing a partially transparent frame.
- TypeScript, targeted ESLint, implementation integrity, master-scan runner tests, package-script integrity (331 scripts across 10 packages), frontend production environment checks and whitespace checks pass. Two tooling checks initially hit sandbox EPERM and passed when rerun with the required local access.
- Automated translation coverage passes: 726 files, 58,523 occurrences, 3,147 active user-visible sources, 409 dynamic patterns, zero missing. A technical choice enum was removed from a nested text ternary using an explicit lookup, not added as a fake translation. This does not replace human Sorani proofreading.
- Final fixture bundle: `entry-82058294aeec70e62f420e1a8acd5304.js`. This test-auth-enabled output must not be published.
- Diagnostic JavaScript exports pass for iOS and Android in `tmp/chat-draft-repair-final`: `entry-5fd8af374baa7f2c8dc20172a3b70572.js` and `entry-cf0fd03d3f9ddc8fb4519d1cff9ecd89.js`. Both include the repair storage marker and exclude the test-auth marker. These are not signed native builds.
- The first combined export reused cached web test-auth settings despite changed environment variables. That web artifact is rejected. A clean web rebuild in `tmp/chat-draft-repair-web-production` produced `entry-1ace3bc66e0cfd8753845170154a1f8c.js`, including repair and excluding `kurdlove_access_state`. Authentication was required and demo/E2E access disabled. Do not publish the mixed first directory or the fixture directory.
- Existing missing Sentry organization/project configuration remains a warning and an open release task. No full master scan or live/native acceptance was performed in this package.

## Remaining boundaries

1. Recovery copies are retained locally; a copy inventory, restore/export controls and retention policy remain to be implemented. They are not an encrypted cloud backup.
2. Repair covers the currently opened draft. Unreadable drafts that cannot be opened through cross-route discovery still need explicit inventory/resolution.
3. Older ambiguous send completions, unknown route contexts, attachment-only drafts and unavailable shared content remain open. Repair does not resolve or cancel pending sends.
4. Cross-runtime atomic coordination, project isolation and recovery after a failed first deletion marker remain open.
5. These are isolated storage/browser checks, not real-device or live-backend acceptance. No real message was sent and no real account changed.

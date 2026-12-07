# Package 75: explicit disposal of unreadable recovery copies

Date: 2026-09-22. Part 1 remains open. No backend changes, real account mutations, commit/push or publication.

## Delivered

- The saved-draft recovery review now lists unreadable recovery copies with an explicit per-copy deletion confirmation. Cancel does not change storage. Raw private content and internal storage addresses are not rendered.
- Only canonical backup addresses belonging to the selected account/mode/scope are eligible. Active draft records, send receipts, readable recovery copies, other accounts and unrelated storage keys cannot be deleted through this operation.
- The confirmation explains permanent removal, recommends exporting the original data first and distinguishes app-owned storage from externally saved files.
- The operation checks account/screen/policy, deletion markers and exact selected bytes again. Changed copies are rejected. Operations share the existing account queue within one runtime. A missing copy permits an idempotent retry; lost removal acknowledgements are reconciled by rereading storage.
- A record that reappears after removal is not automatically removed again. Uncertain outcomes clear the old selection and require a fresh inventory/review. Confirmed deletion followed by an inventory read failure receives a different message from an unconfirmed deletion.
- Ten new user-visible sources have Sorani translations. Actions retain 44px minimum height. The recovery review border now follows the active theme.

## Verification

- 38 new actual-source storage/callback cases and 750 prior focused chat/export cases pass: 788 total. Coverage includes foreign and forged keys, active/readable record rejection, changed data, cancel/current-account guards, storage failures, lost acknowledgements, reappearing records, callback refresh failures and duplicate requests.
- 21 selected browser runs pass: five at 390x844 English, eleven at 360x800 English and five at 360x800 Sorani. Previous draft-library, raw-export and readable-copy management flows are included. Other browser cases were skipped; this is not a fresh full master scan.
- Browser fixtures confirm preservation of active drafts, other copies and messages, reject a changed selected copy, and retry after an injected remove failure. No real user data was changed.
- Visually inspected confirmation screenshots: `rork-2026-main/expo/.tmp/chat-draft-copy-disposal/en-390x844/confirm.png` and `ckb-360x800/confirm.png`. English narrow-screen evidence is also saved under `en-360x800/confirm.png`. Both reviewed dialogs fit without overlap and use explicit destructive/cancel actions.
- Fixture entry: `entry-824d9b5adcc478c8819366e2eb4d868a.js`. This test-access-enabled bundle must not be published.
- TypeScript and targeted ESLint pass without warnings. Implementation integrity, frontend production environment, master-runner regression and package-script integrity pass (336 scripts across 10 packages).
- Translation inventory: 729 files, 58,837 occurrences, 3,186 active user-visible sources, 409 dynamic patterns and 2,608 manual sources. Registered missing sources: zero. Dynamic coverage, active review and all 12 font-contract tests pass. Human language review remains separate.
- Clean diagnostic JavaScript exports pass for web, iOS and Android with authentication required and demo/E2E access disabled. All three entries contain `deleteUnreadableChatDraftCopy` and exclude `kurdlove_access_state`. Output: `tmp/chat-draft-copy-disposal-final`. These are not signed native builds or physical acceptance.
- Final entries: web `entry-87808bfe14d1dfc003fa760780ca9766.js`; iOS `entry-b3745600cc455984cab019502d502fff.js`; Android `entry-4f2bb37bf34905f590b1c5eede80db35.js`. Whitespace checks pass.

## Remaining boundaries

1. Unknown or unreadable active draft records are retained. Deleting them could discard consumed-context or send-generation evidence; this package does not authorize that cleanup or provide repair/import.
2. Noncanonical addresses and oversized recovery archives remain outside this workflow. Known blocked/hidden destinations do not expose recovery actions. Unknown route contexts can be managed only when storage ownership is provable.
3. Account/mode scope is not backend-project isolation. A read followed by removal is not an atomic cross-runtime transaction. Concurrent independent runtimes remain an explicit limitation, not a solved race.
4. Ambiguous older sends, attachment-only contexts, authoritative media ownership, broader app/admin work and authenticated staging acceptance remain open.
5. Native process death, OS storage behavior, assistive technology and physical iOS/Android acceptance remain unverified. The existing Sentry organization/project build warning remains open.

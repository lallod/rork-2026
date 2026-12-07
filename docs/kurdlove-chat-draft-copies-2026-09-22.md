# Package 70: review and restore local draft recovery copies

Date: 2026-09-22. Part 1 remains open. No backend changes, real account mutations or publication.

## Delivered

- Recovery copies is available in chat options, not as an always-visible composer row. Loading is explicit and read-only.
- The list includes only the exact current account, mode, recipient and composer-context scope. Each supported copy can expose the original saved text and the text present before repair, without duplicating identical versions within that copy.
- Copy envelopes and original text ownership are validated separately. Unknown formats and unreadable text are retained and reported without guessing; foreign original text is never exposed as a recovery choice.
- Selecting a copy previews its text beside the current draft. Restore is disabled until the user explicitly selects the saved text. The copy-restoration view does not offer an unrelated empty-draft action.
- Restoration uses the existing guarded repair transaction. It preserves the current draft and original stored bytes in an additional local copy before replacing active text. The source copy remains unchanged. The newer text can subsequently be restored after restart.
- Both review and confirmation reread the selected copy. Changed/deleted source bytes, newer typing, stale screens and account deletion prevent unsafe restoration. The operation cannot bypass unfinished confirmed-send cleanup.
- Restored text has a new generation and consumed shared context. No message is sent automatically, no pending send is cancelled, and old receipts cannot clear the restored generation.
- The list and preview use the existing safe-area modal and scrolling layout. English and Sorani labels are included; authored text remains untouched.

## Verification

- 32 new focused checks pass. They cover copy isolation, unsupported envelopes, foreign original text, invalid scopes, storage failures, no-write review, restart/restore roundtrips, forged or changed selections, typing races, stale screens, account deletion and confirmed-send guards.
- 556 existing focused draft/message checks pass: 588 total including the new checks. Existing account cleanup and repair failure cases remain covered.
- TypeScript, targeted ESLint, implementation integrity, master-scan runner tests, package-script integrity (332 scripts across 10 packages), production environment checks and whitespace checks pass.
- Automated translation coverage passes: 726 files, 58,573 occurrences, 3,156 active user-visible sources, 409 dynamic patterns, zero missing. Nine new interface strings have manual Sorani mappings. Human proofreading remains separate.
- Fixture browser bundle: `entry-8f564f67dd01c65294a5b74302e9c975.js`. Test-auth-enabled fixture output must not be published.
- Final selected browser runs pass: six repair/copy flows at 390x844 English, fifteen at 360x800 English (six plus nine prior regressions), and six at 360x800 Sorani. Total: 27 runs, zero failures; other scenarios were skipped. The long-text case checks dialog bounds and a visible confirmation control of at least 44 pixels, then restores the full text.
- Clean diagnostic JavaScript exports pass for web/iOS/Android with authentication required and demo/E2E access disabled. All include `inspectRecoveryCopy` and exclude the test-auth marker `kurdlove_access_state`. Output: `tmp/chat-draft-copies-final`. These are not signed native installation builds.
- Final entries: web `entry-ffbea66b94ea2a33fac2fba29018afd1.js`; iOS `entry-d99c0bdd1f17901ac6d9989e92af4dcb.js`; Android `entry-279491ae39b8d0bb6030d4045ca9efec.js`.
- Browser screenshots are in `rork-2026-main/expo/.tmp/chat-draft-copies/{en-390x844,en-360x800,ckb-360x800}/copies.png` and `review.png`. English 390x844 and Sorani 360x800 previews were visually inspected.
- The initial browser cases incorrectly shared prior tests' draft scope and expected an empty copy inventory. They were corrected to use distinct fixture contexts; no production copies were removed to satisfy a test.

## Remaining work

1. This is retrieval within the current composer context, not a global account-wide recovery inventory. Unreadable drafts and unsupported contexts from other routes remain open.
2. Copy export, explicit copy deletion and a retention policy remain open. Existing confirmed account deletion removes owned copies. These local copies are not encrypted cloud backups.
3. Older ambiguous send completions, attachment-only drafts, unavailable shared content, project isolation and cross-runtime atomic coordination remain open.
4. Existing Sentry organization/project configuration warning remains. Full master scan, native process-death testing, actual iPhone/Android acceptance and live-backend validation are not established by these isolated tests.

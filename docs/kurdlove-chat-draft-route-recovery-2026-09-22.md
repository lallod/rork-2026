# Package 68: discover and resume drafts across chat routes

Date: 2026-09-22. Part 1 remains open. No backend changes or publication.

## Delivered

- A compact, collapsed Other drafts list exposes non-empty stored drafts for the same account, data mode and resolved conversation. It works from plain and shared-content routes.
- Opening a draft returns to its original supported route and share intent. It does not copy or merge text, create a new share intent, move draft records, or change pending send receipts.
- The original generation and consumed-context flag remain intact. A previously sent shared item stays consumed while later text remains recoverable.
- Before switching, the current draft must finish saving. Failed persistence keeps the current screen and text. The selected stored record is reread and must still match the previewed bytes. A second save barrier protects keystrokes made while that validation was pending.
- Account/focus checks guard asynchronous completion. Existing sends, image selection, voice activity and recovery operations block switching.
- ChatContent now remounts when legacy context fields change, not only when a modern share-intent ID changes. This resets route-owned effects when resuming older supported drafts.
- Read failures and unsupported route contexts are reported without deleting records. User-authored previews are not translated; new controls and feedback have Sorani translations.
- Language inventory now correctly excludes the React Native keyboardShouldPersistTaps enum, with an explicit regression assertion. It does not exclude ordinary user-facing text containing the same word.

## Verification

- 40 new focused checks passed: discovery isolation, no writes during listing/resume, corrupt records, stale selections, draft persistence errors, account deletion, consumed contexts, original-generation retention, route roundtrips on three platforms and actual component navigation guards. The final check covers new edits during target validation.
- 478 existing focused draft/message checks also passed: 518 total. Initial command attempts used an incorrect storage-check filename; the actual local-chat-storage-safety check and the remaining checks were then run successfully.
- Browser: two new flows passed at 390x844; nine selected regression flows passed at 360x800. The two new flows also passed in Sorani at 360x800. Other cases were skipped, not passed.
- The roundtrip browser flow keeps both plain and shared drafts, resumes the original share intent, sends exactly one shared post, types new text, switches away and back, and verifies the consumed attachment stays hidden.
- The failure flow injects a current-draft write error and verifies that navigation is refused and the unsaved text stays visible.
- Browser language checks explicitly exempt only the three exact authored fixture sentences used by the new test. They remain user content, not missing interface translations.
- Screenshots: `rork-2026-main/expo/.tmp/chat-draft-route-recovery/{en-390x844,en-360x800,ckb-360x800}/before-open.png`, `draft-list.png`, `after-resume.png`. English and Sorani list screenshots were visually inspected.
- TypeScript, targeted ESLint, implementation integrity, master-scan runner tests, package-script integrity (330 scripts across 10 packages), frontend production environment checks and diff whitespace checks passed.
- Automated translation coverage: 725 files, 58,443 occurrences, 3,138 active user-visible sources, 409 dynamic patterns, zero missing. Human proofreading and native font acceptance remain separate.
- Final fixture browser bundle: `entry-dcf4d3f7de3648a428d46dcc89f8eb97.js`. This test-auth-enabled output must not be published.
- Final diagnostic JavaScript exports passed for web, iOS and Android with authentication required and demo/E2E access disabled. All include `validateChatDraftResume` and exclude the `kurdlove_access_state` test-auth marker. Output: `tmp/chat-draft-route-recovery-final`. These are not signed native installation builds.
- Final entries: web `entry-cf633ba7ad50d862877b5408ab41471e.js`; iOS `entry-335109c7655aac6ba7cc6130b5a4498f.js`; Android `entry-b643de4ec396251c825ec9c5e2bab677.js`. The existing Sentry organization/project warning remains open.

## Boundaries and next work

1. Retrieval is implemented by reopening original drafts, not destructive migration or automatic merging. Routes that cannot be reconstructed exactly are preserved and reported rather than guessed.
2. Names/images not encoded in older draft addresses cannot be recovered from those addresses. Existing entity lookups or generic shared-content labels are used; entity IDs and share intent are preserved.
3. Corrupt/conflicting records and old ambiguous completion records without consumption metadata still need explicit resolution. Empty attachment-only drafts are not included in this non-empty text list.
4. Cross-runtime atomic coordination, retention/project isolation, failed first deletion markers, durable story flows and transferred-image ownership remain open.
5. Browser fixtures do not establish physical iPhone/Android or live-backend acceptance. No real account was modified and no real message was sent by these tests.

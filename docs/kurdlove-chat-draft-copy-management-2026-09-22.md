# Package 71: export and delete local draft recovery copies

Date: 2026-09-22. Part 1 remains open. No backend changes, real account mutations, commit/push or publication.

## Delivered

- Each readable recovery-copy version has compact export/delete actions in the existing chat recovery dialog. Both require a separate review; cancel leaves storage unchanged.
- Export rereads the exact reviewed copy and checks the initiating account/screen lifetime. The UTF-8 JSON file contains only version, a format identifier and the selected text, without account IDs, conversation IDs or raw recovery records.
- Web downloads use temporary blob URLs released after handoff. iOS/Android use the existing guarded system-sharing helper. The app does not claim that opening a share chooser means a file was saved.
- Native temporary files use the existing app-owned 24-hour cache cleanup policy, including in-flight protection and foreground/startup retry. External files saved or shared by the user are outside this cleanup.
- Deleting a copy removes every text version in that physical copy. The confirmation explicitly distinguishes this from the active draft and sent messages. All corresponding rows disappear only after successful removal or confirmed absence.
- Scope, envelope, selected text and exact stored bytes are validated again. Changed copies and stale accounts/screens are rejected. Storage failure stays visible; a lost removal acknowledgement can be reconciled without deleting another copy.
- Recovery copies do not expire automatically. This policy is visible in the list; users can explicitly delete readable copies. Existing confirmed-account-deletion cleanup remains in place. Exported external files are not deleted by either action.
- Seven new interface strings have manual Sorani translations. Authored text is not translated. Commands retain 44-pixel minimum targets and wrapping layouts.

## Verification

- 40 new copy-management checks pass. They cover scope forgery, changed source bytes, stale sessions, account deletion, remove failures/lost acknowledgements, preservation of current drafts, and UTF-8 export on mocked web/iOS/Android platforms.
- 588 existing focused chat checks and 24 existing personal-data-export/cache checks pass: 652 total including the new checks. Native APIs in these checks are mocked, not physical-device acceptance.
- TypeScript and targeted ESLint pass. Implementation integrity, production environment checks, master-scan runner regression tests and package-script integrity pass (333 scripts across 10 packages).
- Initial sandbox attempts at package scanning and runner subprocesses returned EPERM. Authorized reruns pass; no checks were suppressed.
- Automated translation coverage passes: 727 files, 58,654 occurrences, 3,163 active user-visible sources, 409 dynamic patterns, 2,586 manual sources and zero missing. This does not replace human Sorani proofreading.
- Fixture bundle: `entry-fb07aa165a38601e533597cfbc679845.js`. This test-auth-enabled output must never be published.
- 30 selected browser runs pass: six copy flows at 390x844 English, six at 360x800 Sorani, fifteen at 360x800 English (six copy flows plus nine prior regressions), and three existing repair flows at 360x800 English. Unselected scenarios were skipped; this is not a full browser sweep.
- Browser tests inspect a real downloaded JSON file, cancellation, removal of both versions, preservation after reload, changed-copy rejection, failed removal and lost acknowledgements. Existing long-text restore checks remain covered.
- Screenshots: `rork-2026-main/expo/.tmp/chat-draft-copy-management/{en-390x844,en-360x800,ckb-360x800}/export-review.png` and `delete-review.png`. English export and Sorani deletion previews were visually inspected.
- Clean diagnostic JavaScript exports pass for web, iOS and Android with authentication required and demo/E2E access disabled. All three include `chat-draft-text` and exclude `kurdlove_access_state`. Output: `tmp/chat-draft-copy-management-final`. These are not signed native builds.
- Final entries: web `entry-24e6556ce974af680f2e442299ffbd65.js`; iOS `entry-e46a5a6324029aba5bf877d75c80191e.js`; Android `entry-b1ea9b5e4186b08117c56afc51f12fd8.js`. Whitespace checks pass.

## Remaining boundaries

1. This manages readable copies in the current composer context, not a global account-wide inventory. Unreadable copies/drafts and unsupported contexts from other routes remain preserved and require separate handling.
2. Cross-runtime read/remove is not atomic. The existing queue coordinates only one JavaScript runtime. Project isolation, older ambiguous completions and attachment-only drafts remain open.
3. Once an export is handed to the browser or operating system, a later account change cannot revoke an external file. Native share cancellation, file consumption and process-death cleanup need actual iOS/Android tests.
4. Existing Sentry organization/project configuration warnings remain. No new full master scan, live-backend acceptance, signed native build or physical-mobile acceptance is claimed.

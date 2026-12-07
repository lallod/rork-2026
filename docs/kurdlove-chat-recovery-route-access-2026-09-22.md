# Package 72: access recovery data on other chat routes

Date: 2026-09-22. Part 1 remains open. No backend changes, live account mutations, commit/push or publication.

## Delivered

- Other drafts now includes unreadable active drafts on supported routes in the same conversation, not just readable text. Their rows use a generic label without rendering corrupt/raw stored content.
- Recovery-copy addresses are also discovered when their original route no longer has a nonempty active draft. Multiple copies on one route produce one route entry. Existing readable and unreadable active-draft entries take precedence to avoid duplicate navigation rows.
- Opening a recovery route flushes the current draft, validates the selected storage address and exact observed bytes, then checks the screen/account and current draft again before navigation. Changed/deleted sources and storage failures prevent navigation and preserve current text.
- Address validation grants navigation only. It does not decode corrupt content, authorize deletion or bypass the existing repair/copy review. No message is sent automatically.
- Discovery excludes other accounts, data modes, recipients and the currently open route before reading payloads. Backup keys must have the known canonical structure. Unsupported route contexts stay unopenable and retain the existing warning.
- The existing compact expandable list, 44-pixel minimum targets and independent scrolling are retained. Two new labels have manual Sorani translations.
- A missed translation-audit classification from package 71 is fixed: the exact dated draft-export filename template is recorded as technical text. Regression assertions retain both visible recovery labels as translatable. This does not broadly exclude filenames or human-facing strings.

## Verification

- Route-recovery tests: 67/67 pass, including 27 new cases. Cases cover unreadable records, copies without active drafts, deduplication, foreign scope exclusion, malformed keys, changed/deleted sources, account deletion during validation, read failures and actual navigation callbacks.
- 612 other focused chat/export checks pass: 679 total. These use isolated storage/session fixtures and mocked native APIs, not live data or physical devices.
- TypeScript and targeted ESLint pass. Implementation integrity, production-environment checks, master-scan runner regressions, package-script integrity (333 scripts across 10 packages) and whitespace checks pass.
- 24 selected browser runs pass: three new cases at 390x844 English; fourteen new/existing route, repair and copy cases at 360x800 English; seven recovery/repair/long-text cases at 360x800 Sorani. Unselected scenarios were skipped. No full browser or master scan is claimed.
- Browser assertions verify no raw corrupt text in the list, access to repair without storage mutation, recovery from a copy on an otherwise empty route, original-route identity, unchanged messages/current drafts and rejection of changed recovery data.
- Fixture bundle: `entry-2c7ef300dd0f7c38b27dfea5f0c9f007.js`. This test-auth-enabled bundle must not be published.
- Screenshots: `rork-2026-main/expo/.tmp/chat-recovery-route-access/{en-390x844,en-360x800,ckb-360x800}/unreadable-list.png`, `unreadable-review.png` and `copy-review.png`. English and Sorani list screenshots were visually inspected. These are recovery-control checks, not approval of the entire chat design.
- Translation coverage: 727 files, 58,674 occurrences, 3,165 active user-visible sources, 409 dynamic patterns, 2,588 manual sources and zero missing. Dynamic coverage, active review and all 12 font-contract checks pass. Human Sorani proofreading remains separate.
- The initial coverage-report overwrite failed with a Windows filesystem error. The previous generated CSV was preserved in `tmp/package72-coverage-before.csv`; regeneration and subsequent coverage checks pass. No translation assertions were bypassed.
- Clean diagnostic JavaScript exports pass for web, iOS and Android with authentication required and demo/E2E access disabled. All include `validateChatDraftRecoveryTarget` and exclude `kurdlove_access_state`. Output: `tmp/chat-recovery-route-access-final`. These are not signed native installation builds.
- Final entries: web `entry-1a029a80f706972cf90a71726f26553f.js`; iOS `entry-262412e096ff4c3eb1e19bc4546a5f32.js`; Android `entry-112c1ad55f5b4f5c59233a736c3b0526.js`.

## Remaining boundaries

1. This is route recovery within the current conversation, not an account-wide list across all conversations. Unknown routes and malformed/noncanonical addresses are not guessed.
2. Unreadable copies can now be reached through their known route, but raw export, destructive disposal and reconstruction of unsupported/corrupt envelopes remain separate deliberate workflows. Existing data are preserved.
3. Current unreadable/unsaved drafts must still be resolved before opening another route. This change does not bypass that protection. Attachment-only contexts, unavailable shared content and older ambiguous completions remain open.
4. Project isolation, cross-runtime atomicity, image ownership, live-backend acceptance, native process death and actual iOS/Android acceptance remain open. Existing Sentry organization/project configuration warning remains.

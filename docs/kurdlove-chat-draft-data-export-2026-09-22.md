# Package 74: private recovery files for saved chat data

Date: 2026-09-22. Part 1 remains open. No backend changes, real account mutations, commit/push or publication.

## Delivered

- Saved drafts now offers an explicit recovery-file review. This works for canonical account-owned scopes with unknown route contexts, unreadable active drafts and malformed recovery-copy payloads. It also gives access to copies hidden behind a readable active draft.
- Review describes the privacy implications before a separate Save recovery file command. Raw content is never rendered in the dialog. Cancel returns without writing or removing stored data. Known blocked/hidden destinations do not expose the action.
- Inspection captures the active record and all canonical copies on the selected scope. It reads no other account, mode or conversation payloads. Unprovable/noncanonical addresses are excluded rather than guessed.
- Export checks current account/screen/policy, deletion markers and the entire reviewed record set again. Changed bytes, added or removed records and read failures reject the export. No partial archive or silent truncation is allowed: the limit is 64 records and one million UTF-16 code units across keys and payloads.
- The JSON file preserves original storage-key and payload strings, including unreadable content. It contains private text/account identifiers and is explicitly not a repaired draft or an import format. It performs no network upload or message send.
- Web uses a downloaded JSON file and releases the temporary blob/link. iOS/Android use the existing private export cache and system share chooser, with another account check immediately before handoff. Recovery filenames are included in the existing bounded 24-hour cleanup policy. User-saved external copies remain outside app deletion control.
- No new destructive operation is introduced. In particular, removing active draft records could remove consumed-context/send-generation evidence; this package deliberately does not treat raw export as deletion authorization.
- Five new user-facing strings have Sorani translations. The filename remains technical text, with a regression assertion that the visible labels remain translatable. New checks are registered in package scripts and the local master runner.

## Verification

- 39/39 new actual-source checks pass, plus 711 prior focused chat/export checks: 750 total. Tests use injected storage, session and native-file fixtures, not live accounts or physical phones.
- Coverage includes exact round-trip preservation, foreign-scope exclusion, unknown contexts, corrupt copies, changed/removed/added records, forged reviews, stale/deleted accounts, read retry, size/count limits, native share availability, account changes during file writing, export-cache expiry and actual UI inspection/export callbacks.
- TypeScript and targeted ESLint pass without warnings. Implementation integrity, frontend production environment, master-runner regressions, package-script integrity (335 scripts across 10 packages) and whitespace checks pass.
- 18 selected browser runs pass: five new/library cases at 390x844 English, eight new/library/previous copy-management cases at 360x800 English, and five new/library cases at 360x800 Sorani. Unselected cases were skipped. This is not a full browser or master scan.
- Browser tests download and parse the file, compare original raw payloads, verify no foreign data or message changes, cancel review, reject changed source data and reopen a fresh review. Screenshots were captured after completing CSS animations.
- Visually inspected screenshots: `rork-2026-main/expo/.tmp/chat-draft-data-export/en-390x844/review.png` and `ckb-360x800/review.png`. Additional English narrow-screen evidence is under `en-360x800/review.png`.
- Fixture entry: `entry-3fd8e9ce0c8816056c32e62bf3a1074b.js`. This test-access-enabled bundle must not be published.
- Translation inventory: 729 files, 58,787 occurrences, 3,176 active user-visible sources, 409 dynamic patterns and 2,598 manual sources, with zero missing in the registered inventory. Dynamic coverage, active review and all 12 font-contract tests pass. Human language review remains separate.
- Initial translation report overwrite failed with a Windows filesystem error. Decompressing that generated CSV restored access; the complete check then passed. No assertions were disabled.
- Clean diagnostic JavaScript exports pass for web, iOS and Android with authentication required and demo/E2E access disabled. Each entry contains `readChatDraftDataExport` and `saveChatDraftDataExport` and excludes `kurdlove_access_state`. Output: `tmp/chat-draft-data-export-final`. These do not represent signed native builds or physical acceptance.
- Final entries: web `entry-2bbd4b5132ab5b1bb2007bfaf5066464.js`; iOS `entry-6706138b69b18f9b238041abc0781bed.js`; Android `entry-d546ae4dc81aca1fc6a94f6aa973fcdd.js`.

## Remaining boundaries

1. No automatic repair/import or destructive disposal of unknown active records/corrupt copy envelopes. Send-receipt and consumed-context protections must be designed before destructive cleanup. Existing explicit deletion for validated readable copies is unchanged.
2. Noncanonical ownership cannot authorize export. Oversized archives are retained but require a future bounded/streaming workflow. Provider-only/unknown routes remain unnavigable even when their raw data can be exported.
3. Account/mode scoping is not backend-project isolation. In-runtime serialization and exact snapshots do not provide cross-runtime atomicity. The file is the validated snapshot, not a guarantee that storage cannot change after it has been handed off.
4. Authoritative media ownership, ambiguous older sends, attachment-only contexts, live-backend/staging acceptance and broader app/admin release work remain open.
5. Native chooser cancellation, OS file protection, process death, assistive technology and physical iOS/Android acceptance remain unverified. Existing Sentry organization/project build configuration warning remains open.

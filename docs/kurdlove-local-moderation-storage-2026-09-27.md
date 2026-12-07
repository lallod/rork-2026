# Local/demo request storage and truthful completion

Date: 2026-09-27. Scope: local/demo account-deletion requests, verification requests and content reports. This is a bounded local fix, not app/admin release approval.

## Findings and changes

- Settings previously replaced an unreadable moderation queue with cached data or an empty list. Malformed stored JSON also became an empty list. A later save could silently discard earlier requests.
- Separate read/modify/write operations could overwrite concurrent requests. The older global storage address had no proven project or submitting-account identity.
- Local deletion and verification notices implied administrator review, but the flow only wrote to device storage. Demo reporting could attempt a live submission when its target existed in live lookup data.

The shared local request helper now uses `kurdlove:local-moderation:v2:[project,ownerId]` with a versioned envelope containing the exact project, local profile identifier and items. It validates field types, enums, ownership and unique IDs before accepting a stored record. New request IDs use UUIDs. Writes are serialized within one app runtime, preserve existing rows, detect observed intervening changes and verify read-back. Identical retries do not create another row; conflicting reuse of an ID fails closed. Deduplication uses structured tuples instead of delimiter concatenation.

The older `kurdlove_local_moderation_queue` is detected by address only. Its payload is not opened, merged, reassigned or deleted. Its presence blocks local request operations with a translated explanation, even if a new scoped record also exists. A display name is not ownership proof. Other projects and other accounts are not opened by this helper.

Settings and reports use targeted guarded appends, not optimistic global cache replacement. Account changes prevent late UI confirmation; already-started storage writes are not falsely presented as canceled. Reporting remounts its form when the exact local owner changes. Demo reports never upload evidence or submit to the server. Evidence-photo previews explicitly state that they are not saved in demo mode. Real-account reporting retains its existing upload/submission flow.

Demo deletion is explicitly a **local request**, not deletion of an account or messages. The button, explanation and completion notice now state this. Verification and report notices also distinguish local saving from delivery to moderators. Errors use visible error styling and are not truncated to two lines. New copy has Sorani translations; web deletion confirmation translates its title and message.

## Verification

- `node scripts/local-moderation-storage-check.cjs`: **61 PASS** against actual storage source and extracted actual settings/report callbacks. Covers corrupt data, foreign/unlinked records, account departure, concurrent writes, exact retries, lost acknowledgments, read-back mismatch, ID/dedupe collisions, preserved hidden rows, local-only reports and unchanged live reporting.
- `node scripts/report-draft-safety-check.cjs`: **49 PASS** existing regression cases, updated to the targeted append boundary and exact local form identity.
- Final selected scan: **10 PASS**, `tmp/master-scan/2026-09-27T01-45-53-220Z-d6afae40/results.json`. Stages: scan policy, script syntax, full active i18n checks, button checks, runtime checks and policy tests, settings account safety, report draft safety, local moderation storage, Expo typecheck/lint. The other 201 stages were not run in this package.
- Mobile browser checks: `scripts/local-moderation-visual-check.cjs`, evidence in `tmp/local-moderation-mobile-2026-09-27/results.json`. Five contexts: WebKit English 390x844; Chromium Sorani 360x800; Chromium English 320x568 dark; WebKit Sorani 430x932 dark; WebKit English landscape 568x320. Tests exercise cancel/confirm/repeat, report success, corrupted data/retry, retained draft text, unlinked legacy records, translations and horizontal layout. All nonlocal requests are blocked; no network write is attempted. No page errors. Screenshot review covers Sorani error layout, narrow dark report success and landscape deletion controls.
- Normal local preview: welcome and navigation to sign-in verified with agent-browser at `http://127.0.0.1:8098/welcome`; no captured runtime errors. Image: `tmp/local-moderation-preview.png`.
- The five browser contexts were rerun successfully on the final diagnostic web entry `6cb645352026b4e1dbbd81f11bc255f1`, after the last translation-composition fix. Diagnostic flags were process-local; no `.env` file was changed.
- Normal web/iOS/Android local export: `tmp/local-moderation-export-2026-09-27`. Web entry `7325c229433275c7d614faa79903ec3c`, iOS Hermes `f95532f26c2dffa2eb01a40d07eaf53c`, Android Hermes `803f505d739f4cfd2c5b0728866ab6c7`. These are unsigned export artifacts, not installed-app acceptance. Diagnostic demo export is separate at `tmp/local-moderation-demo-export-2026-09-27` and must not be published.
- Targeted `git diff --check` passes. The worktree already contained unrelated and earlier uncommitted work; it was not reverted.

Initial checks found one technical text prefix classified for translation and a dynamic source expression that bypassed its earlier translation composition. Both were corrected; the final language checks pass. Initial browser fixtures assumed a normalized message owner; they were corrected to use the exact local profile ID `me`. No account ID inference was added to application storage.

## Remaining boundaries

- There is no confirmed local/demo account-deletion lifecycle here. A local request must not trigger destructive cleanup. A separate explicit reset/deletion flow, scoped storage cleanup and interrupted-cleanup recovery still need implementation and tests.
- Legacy ownership reconciliation, explicit repair/export and retention limits remain open. No automatic expiry, migration or deletion was introduced.
- AsyncStorage is not encrypted storage or a server authorization boundary. Project/account scoping prevents accidental mixing by the app; it does not protect against someone who controls the device storage.
- A runtime queue and comparison reads are not a cross-process transaction. A competing process can still change data between the final comparison and the write; stronger cross-runtime coordination remains open.
- Verification callback behavior is covered by source tests; the five browser contexts exercise deletion/report screens, not every verification screen state. Physical iOS/Android dialogs, keyboards, large system text, screen readers, process termination and disk-pressure behavior still require device acceptance.
- No backend, database, admin rights, live account data, deployment or publication was changed. No commit or push was made.

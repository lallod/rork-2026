# Message outbox account-deletion lifecycle

Date: 27 September 2026. Local implementation and isolated verification only.

## Finding and implementation

Accepted account deletion previously cleaned drafts and other recovery journals, but not the live message outbox. Pending message bodies, attachment references, stopped attempts and acknowledged send receipts could remain on the device. In-flight writes could finish after cleanup.

- Both Supabase and alternative API deletion flows capture outbox ownership before the request and invoke cleanup only after validating the server receipt. Account switching cannot delete the replacement account's queue or sign it out. Ordinary logout leaves saved messages intact.
- Persistent `kurdlove:message-outbox-deletion:v1:` markers use canonical `[project, sender]` addresses. Retirement begins in memory immediately; durable intent is verified before removal and before waiting for earlier queue mutations.
- Only canonical v3 queue addresses belonging to that project and sender are erased, across recipients, even if their payload is unreadable. Other accounts/projects, local/demo stores, drafts and unrelated keys are untouched.
- Queue reads, new attempts, confirmations, finalization, review/export and stopping uncertain attempts reject retired accounts. Delayed writes recheck retirement and remove their residue. Completed markers remain as small tombstones to prevent reopening or resurrection.
- Startup, foreground and the existing retry button resume cleanup. Earlier accepted deletions are recognized from canonical project-bound live draft-deletion markers; projectless equivalents cannot authorize erasure.
- Partial failures and unproven v1/v2 or ambiguous v3 addresses keep cleanup incomplete. Old payloads are not opened or assigned a project for deletion. The existing anonymous English/Sorani cleanup notice remains available after logout without exposing message text or account identifiers.

## Verification

- **67/67 new checks** exercise actual outbox, authentication and retry code with isolated storage: both providers, account/project separation, corrupt records/markers, historical markers, restart, failed/silent/lost storage acknowledgements, eight delayed-write variants, revoked reviews, repeated cleanup, rejected server receipts, account switching, logout and stalled cleanup.
- **23/23 selected control groups pass**, including TypeScript/lint, deletion receipts, all five recovery journals, auth transitions, queue recovery, uncertain-message review and draft/story acknowledgement regressions. Evidence: `tmp/master-scan/2026-09-26T23-30-56-690Z-67ebd34c/results.json` and `summary.md`. The other 185 registered stages were not run in this selection.
- **16/16 final-source mobile-browser scenarios pass** in WebKit/Chromium at 320, 360, 390 and 430 CSS-pixel widths, English/Sorani and light/midnight themes. Eight exercise actual root cleanup, failed removal, retry, current/historical markers, foreign-data preservation and unresolved legacy data after restart. Four cover drafts/old receipts; four cover uncertain API sends, export, stopped attempts and newer drafts. All external requests are intercepted; none are forwarded.

Browser results and before/after screenshots:

- `tmp/outbox-deletion-final-mobile-2026-09-27/results.json`
- `tmp/outbox-deletion-verified-api-mobile-2026-09-27/results.json`
- `tmp/outbox-deletion-draft-regression-2026-09-27/results.json`
- `tmp/outbox-deletion-verified-send-regression-2026-09-27/results.json`

The notice was visually inspected at 360px Sorani and 320px English. Retry targets meet 48px minimum dimensions; translated text and horizontal overflow checks pass. The local welcome preview loads without reported browser runtime errors.

Final diagnostic exports:

- Normal: `tmp/outbox-deletion-final-export-2026-09-27`; web `87d3ab8bde983500af3cd47a3420910d`, iOS Hermes `657f457558d6effdfeb5020ccf86a125`, Android Hermes `babbc86e1d2928bac12dfd124e649094`.
- API: `tmp/outbox-deletion-verified-api-2026-09-27`; web `e0e3a7ccb9de0a0aa89b2d110ecdc129`.

The first API export retained stale provider configuration in the bundler cache and is not acceptance evidence. Rebuilding with `--clear` fixed it; browser scripts now reject exports missing the required API fixture origin. Two preexisting uncertain-message fixtures were updated to the project-bound address introduced by the preceding package, keeping their original assertions. Final script integrity passes for 350 scripts across 10 packages; the write-concurrency contract check also passes.

## Remaining boundaries

1. Projectless drafts, copies and queues need evidence-based ownership reconciliation. Equal account IDs or matching text alone are insufficient. They are not silently migrated, exported, resent or bulk-deleted. Project-bound acknowledgement evidence remains while an account is active; accepted account deletion now erases its owned outbox, including receipts.
2. Local/demo message histories and send journals need their own ownership/retention/deletion review. Normal retention for active accounts, uncertain attempts and completed tombstones is unchanged.
3. This removes local queue records, not original media files, remote attachments, sent server messages, external exports, OS backups or other devices. It cannot undo an already-started network send. Server authorization/deletion acceptance remains separate.
4. Same-runtime queues and durable retirement checks are not cross-process transactions. If no deletion marker can be persisted before process death, only in-memory retirement remains. Native storage failure, process death, reinstall/backup and physical iPhone/Android behavior still need acceptance testing.
5. No signed native build, store submission, backend migration, production account deletion, publication, commit or push occurred. Existing Sentry organization/project warnings and the wider app/admin and staging plan remain open.

Next local priority: inspect local/demo message and send-journal ownership, then implement explicit legacy-data recovery only where ownership can be proved.

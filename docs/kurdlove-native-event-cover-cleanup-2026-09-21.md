# Package 42: conservative native event-cover maintenance

Date: September 21, 2026. Local app implementation only; no provider, backend, production-data, deployment, commit/push or store changes.

## Implemented

- Added `fetchLocalEventCoverReferences`, which reads the complete validated local event store through its existing queue. It does not deduplicate, hide QA rows or apply display visibility filters. Corrupt or unavailable storage fails; it is never treated as an empty set of references.
- The native helper reads the current owner's/project's recovery journal before the complete event references. This order preserves the normal journal-to-published-event handoff, where the event is written before its journal is cleared.
- Referenced covers and covers prepared during this JavaScript runtime remain pinned until the runtime ends. Active preparation blocks cleanup. A preparation started during asynchronous reference reads invalidates that scan, even if the preparation finishes before the reads do. A timed-out operation remains active until its underlying native work actually settles.
- Cleanup is restricted to immediate-child files in the exact hashed owner/project directory. It never deletes directories or follows recursive traversal. Only recognized UUID `.part` scratch files with valid timestamps at least seven days old can be deleted. Missing, invalid or future modification times and fresh creation times preserve the file.
- Read errors, stale accounts and overlapping cleanup skip destructive work. Inaccessible files are retained for a later attempt. Invalid non-string owner IDs are now rejected explicitly instead of being implicitly converted by a regular expression.
- Old content-hash `.jpg` files with no known references are counted as **retained candidates**, not deleted. Current-owner reference reads and same-runtime guards do not establish that every other journal/runtime has released a final image. This package deliberately does not enable automatic final-image garbage collection.
- The local-event recovery gate starts this best-effort maintenance in the background. It does not wait for cleanup before loading the saved draft. Cleanup failure or a stalled cleanup read does not prevent the recovery screen from opening. Web cleanup is a no-op; live event creation is unchanged.
- No journal is expired or erased by this maintenance. Normal logout, a local deletion request, journal discard, and final-image destruction remain separate operations. The candidate count is an internal helper result, not a new admin inventory screen.

## Verification

- `node scripts/native-event-cover-cleanup-check.cjs`: **42/42 PASS**. Actual native helper with filesystem/storage adapters; scratch age and filename boundaries, exact owner/project paths, all-row references, corrupt storage, retained final images, pinned references, active and late preparations, overlapping scans, stale accounts, failed deletions, web no-op and actual recovery-gate callback behavior with hung/rejected optional cleanup.
- Regressions: **37/37** native cover cases, **155/155** local event storage cases, **63/63** journal recovery cases, **34/34** web/base cover cases, **28/28** local publication cases and **66/66** creation-draft cases PASS: **383 cases**.
- `node scripts/local-event-recovery-visual-check.cjs`: **15/15 PASS**, no page errors or outbound requests. Real screen/recovery-gate/web journal/event store with isolated providers; English/Sorani, light/dark, 320/390px and short-screen actions. Screenshot output: `.tmp/local-event-recovery/`. The narrow Sorani/dark recovery screenshot was inspected. No layout changes were made. The repository's Playwright harness was used because `agent-browser` was not installed.
- Final TypeScript, lint, package-script integrity, master-runner policy tests and `pnpm i18n:check` PASS. The language scanner reports zero missing among 3,111 classified active-user texts; this is not human/native language acceptance.
- Fresh iOS and Android JavaScript exports PASS, with authentication required and demo/E2E access disabled. Both bundles include `cleanupLocalEventCovers`. These inspectable `--no-bytecode` exports are not signed app binaries, device execution or native filesystem acceptance.
- The existing Sentry organization/project configuration warning remains. No monitoring provider setup or delivery was verified.
- Added `active-app:native-event-cover-cleanup-check` and the `native_event_cover_cleanup` master stage. No full master scan or 71-route release matrix was rerun in this package. Historical package 40's 112 passing stages and 34 unrun stages must not be presented as new package 42 evidence.

## Final Export Identity

The first iOS export preceded the final account/timestamp guards. Only these final exports are evidence for the final runtime source:

| Platform | Bundle | Bytes | SHA256 |
| --- | --- | --- | --- |
| iOS | `tmp/native-event-cover-cleanup-ios-final/_expo/static/js/ios/entry-988d497fa9b209abf957617e99903654.js` | 9,040,373 | `fd048bf7b020cf21115f0890c7f6b99885b7f4487def67de88390e6deaf72f5c` |
| Android | `tmp/native-event-cover-cleanup-android/_expo/static/js/android/entry-b0e53c5c736775372a42dcf9380ff385.js` | 9,197,237 | `20594e373c2283eeb0ab4171fefa38a68d498ea9a3bda9e4bbdadeb55a0c327b` |

## Still Open / Next

1. Confirmed-account deletion/restart cleanup: distinguish authoritative completion from queued/local requests and ordinary logout. Preserve recoverable records on uncertain responses. Remove the exact owner's journal, device-bound keys and eligible local media only through a verified lifecycle.
2. A durable, coordinated registry of final-image ownership across journals, published events and active writers. The current helper does not enumerate/decrypt every account/project journal or establish cross-runtime transactions. Final-image candidates remain retained until this is resolved; same-runtime pins are not a cross-process lock.
3. Native process death during file operations, low storage, permission/device-lock failures, backup/reinstall, container-path changes, actual performance and physical iPhone/Android acceptance. Scratch cleanup cannot prove another indefinitely stalled process has finished; it is restricted to unpublished temporary files, never final published media.
4. Journal retention/expiry policy, unsent/live draft durability and the shared sanitizer's intermediate-file/object-URL ownership. No automatic destructive journal TTL was introduced.
5. Full release regression/staging/security and the remaining app design, Sorani, integration and admin plan. P01/R01/R08 remain open. Nothing is published.

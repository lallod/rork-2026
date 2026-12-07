# Verification recovery deletion, package 47

## Implemented

After a validated accepted Supabase account-deletion receipt, the app now retires the initiating account/project's version 2 verification journal. Capturing the cleanup operation before the request is inert; rejection or an invalid receipt never starts cleanup. Normal logout and the alternative API deletion path do not retire this Supabase-only journal.

- A separate durable marker is written before erasing journal data. It is not queued behind a potentially stalled legacy network lookup. Same-runtime retirement takes effect immediately, even if local storage is failing.
- Journal reads, creation, migration and ordinary completion cleanup check retirement. An upload already running in the same module runtime rechecks retirement through its existing continuation guards before starting subsequent remote steps. A request already dispatched or committed is not canceled or undone.
- Exact project/account journal keys can be erased even when their payload is malformed. Unknown keys, other accounts and other projects remain untouched.
- A proven migrated legacy record is removed only when both its request and media IDs match the scoped journal. The scoped proof survives failed legacy removal for a later retry. Unproven, changed or malformed global legacy records are retained.
- Startup, foreground and web reconnect retry incomplete cleanup. The sweep processes canonical, valid markers belonging to the currently configured project, without needing a user session. Markers remain after successful cleanup to block late writes and recovery resurrection.
- Local cleanup stays within the existing five-second account-bound sign-out wait. Cleanup failure does not misreport an accepted server request as rejected and cannot log out a replacement account.

No backend schema, policy, provider configuration, remote media or account was changed by these tests. The marker contains deletion state, while its key contains project/account identifiers; this is not anonymous metadata or proof of full-device erasure.

## Focused verification

- **45/45** new actual-source isolated cases PASS: accepted/rejected receipts, exact scope, startup retry, lost acknowledgements, partial failure, late writes, stalled legacy lookup, proven/unproven legacy cleanup, in-flight submission guards and bounded sign-out.
- **400** focused regressions PASS: 53 project-recovery, 50 verification recovery, 51 event deletion, 31 story deletion, 57 auth mutation, 50 deletion receipt, 26 audit probes, 44 story journal and 38 story upload cases.
- The actual root effect is checked for web/iOS/Android startup/foreground and web reconnect, including rejected cleanup promises and listener teardown. These are isolated source tests, not execution on physical phones.
- TypeScript and lint PASS.
- **119/119** default local master-scan stages PASS on final app source; 34 non-default stages were not run. Evidence: `tmp/master-scan/2026-09-21T09-13-39-266Z-80c19daf/results.json` and its per-stage logs. This includes i18n/font contracts, 314 package scripts, final web artifact checks, auth/privacy/media checks and admin guards. It is not deployment or whole-release approval.
- The scan completed at `2026-09-21T09:20:50.775Z`; only documentation was updated afterward. `git diff --check` passes, with existing line-ending warnings only.
- Web/iOS/Android JavaScript exports PASS in `tmp/verification-deletion-final`. Final entry hashes: web `60c3fb939291c262d41f8d9a78caee10`, iOS `fe71b99d1c9d0d3a75b8695503ffdac5`, Android `d8a8678f83c3d78f751325c4fdbe2474`.
- The normal web `dist` was also freshly exported from the final source with authentication required and demo/E2E access disabled; it has the same web entry hash.
- **71/71** signed-out browser routes PASS at 390x844 on that final web build. The existing Playwright route suite was used because `agent-browser` is unavailable. Its temporary local server and browser were closed by the suite. This checks public/auth gates and startup behavior, not authenticated verification or live account deletion.

No new visual screenshot matrix or physical device acceptance is claimed. Sentry still warns about missing organization/project configuration; delivery remains unverified. JavaScript exports are not signed native binaries.

## Remaining work

1. Add deliberate recovery/support handling for legacy attempts with no verifiable project evidence. Do not infer ownership from absence or silently discard an uncertain submission.
2. Add visible pending-cleanup state and server-backed reconciliation for total storage failure before a marker is persisted. If the process dies before any durable write, in-memory intent is lost.
3. Coordinate media ownership across journals, local images, caches, older clients, multiple runtimes and backup/reinstall. The queue is not a cross-process transaction; a different runtime's already-dispatched remote request is not stopped by this local marker alone.
4. Verify server deletion/retention, live RLS and concurrency against staging. This package does not delete stored selfies or prove that deferred server erasure completed.
5. Continue the broader app/admin/design plan and final physical iPhone/Android acceptance. The whole release is not marked complete.

No real account mutation, migration, commit, push or publication.

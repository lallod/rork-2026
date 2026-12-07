# Verification project recovery, package 46

## Implemented

New verification journals use version 2 keys scoped to the configured Supabase origin and account UUID. The configured URL is captured when the module loads, like the existing Supabase client configuration. Invalid URLs/accounts and malformed or mismatched records fail closed; empty stored strings are no longer mistaken for missing attempts.

- Same-runtime journal operations serialize by project/account. Concurrent creates reuse the first saved request/media identity rather than overwriting it. Submission deduplication uses the same scope.
- Clearing a completed attempt must match both its request ID and media ID in the captured project. Caller input is snapshotted before queued work.
- Version 1 records are not blindly reassigned. The existing account-pinned client checks the exact request and its selfie asset, then the exact media record, then the exact private storage path. Positive matching evidence allows migration with unchanged IDs. Conflicting evidence, read failure or absence prevents migration and new uploads.
- Migration writes the scoped record before any old-key removal. The scoped record carries a legacy-cleanup flag. Completion removes the matching old record before removing the scoped record, so interrupted cleanup can resume without resurrecting an already completed request.
- The media integrity guard now permits read-only metadata queries while rejecting direct insert/update/upsert/delete and unclassified query chains. Seven guard regression examples cover this distinction. Upload writes still use the shared recovery helper.

No new backend endpoint, schema, policy or remote cleanup was introduced. The journal contains IDs/project context, not selfie bytes or access tokens. Storage keys and payloads still contain identifying metadata; this is not an encryption or whole-device erasure change.

## Verification

- **53/53** new actual-source isolated cases PASS: project/account isolation, canonical URLs, malformed storage, concurrent creation, lost acknowledgements, deliberate legacy migration, cleanup order, changed legacy records, three remote evidence stages, conflicting evidence, offline failures and account switches.
- **270** focused regressions PASS: 50 verification recovery, 57 auth mutation, 50 deletion receipt, 31 story deletion, 38 story upload and 44 story journal cases.
- TypeScript, lint, media/auth-provider/implementation integrity, package-script integrity (313 scripts), master-runner regressions and `git diff --check` PASS.
- Sorani inventory/coverage PASS: 3,111 classified visible sources, zero missing. No new user-facing text was introduced.
- Final web/iOS/Android JavaScript exports PASS at `tmp/verification-project-final`, with auth required and demo/E2E flags disabled. Web entry: `93391624b857ccf03cb1c64d5b656d7f`; iOS: `7a01c984c046d7a798dbee5cc8b9bf14`; Android: `4ab4e711f2778d332aeb969169874b98`.

The first media-integrity run rejected the newly added read-only query under its old all-query ban. The rule was corrected, regression-tested and rerun successfully. This was not a failed upload test or a bypass added to application code.

These tests use local storage/transport fixtures. They do not establish live RLS behavior, browser/native visual acceptance or cross-device uniqueness. No new browser screenshot matrix, full master scan or signed native build was run. The export still warns about missing Sentry organization/project configuration; delivery remains unverified.

## Next and limits

1. Add validated account-deletion cleanup for version 2 verification journals, with a durable retired marker, late-write protection and startup/foreground retry. Do not erase unknown global legacy data as though it belonged to the current project.
2. A legacy record created before its first successful upload has no remote project evidence. It remains preserved and blocks replacement through the existing translated retry/error state. A deliberate owner/support-assisted reconciliation workflow is still required; there is no automatic discard or inference from absence.
3. The queue coordinates one module runtime only. Concurrent browser tabs/processes, cloned backend IDs, backups/reinstall and conflicts between an older app and a newer app remain separate lifecycle concerns. There is no claim of atomic cross-runtime migration.
4. Total storage failure before a deletion marker is persisted still needs server-backed reconciliation and visible pending-cleanup status. Media files, other caches/drafts and final remote erasure remain in the broader plan.
5. Fresh whole-app release QA, staging behavior and physical iPhone/Android acceptance remain open.

No real account or database mutation, backend/provider change, commit, push or publication.

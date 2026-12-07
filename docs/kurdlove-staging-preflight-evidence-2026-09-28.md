# A06: Existing Staging Delta And Chat Package Evidence

Date: 2026-09-28. Task: A06 in the single locked `PLAN.md`.
Target: existing staging `jajzwkfwuoxkvisvznet`, not production.
Git base remains `69f658380854e2dad909d1345e044c22c5ed9fb8`; the working tree is not a frozen release candidate.

This is a bounded, read-only delivery. It does not reopen the completed app,
account-lifecycle or visual work. No migration, function, bucket, scheduler,
administrator, retention policy or user row was changed. No worker was invoked.

## Recorded Migration Delta

[Chat package manifest](verification/a06-staging-preflight-2026-09-28/chat-package.json)
records the exact candidate hashes and 20/20 passing metadata prerequisites.

- 171 local migration files, 169 recorded staging versions.
- All 169 recorded SQL sources match local files after line-ending normalization
  and outer whitespace trimming. No unknown remote versions or missing historical SQL text.
- Exactly two pending files: `202609250001_synthetic_message_history_pages.sql`
  and `202609250002_synthetic_message_send_receipts.sql`.
- The legacy send function has the expected signature and is callable by authenticated,
  not anonymous, clients. Both new contracts and the new history index are absent.
- Required dependency signatures and the valid, ready, unconditional sender/attempt
  unique index exist. RLS is enabled on the five scoped tables.
- Neither anonymous nor authenticated clients have direct message writes, including
  column-level grants. Ordinary client roles cannot bypass RLS.
- The scoped AI-message table has zero rows and occupies 32 KiB at this observation.
  This does not mean the application has no ordinary messages or other data.

Migration history equality is not proof that every deployed SQL object is unchanged.
The checks above are catalog checks, not actual two-account JWT/RLS/concurrency tests.
The previously delivered local SQL tests remain evidence within their original limits;
they were not relabeled as fresh remote tests or rerun as a new full scan.

The candidate source hashes are:

| Candidate | SHA-256 |
| --- | --- |
| History pages | `6ff9c152f0930136e6adbe304d2db4a66edb8623cc412d04616fad0ff8d9a9b4` |
| Send receipts | `55b1a95d4df3035feab96bb2ffe357b7d22c98675a20a80238df53f06ba4daec` |

The prior definitions, owners, ACLs, policies, indexes and metadata are retained
locally under `tmp/a06-chat-package/01d1071b-8366-452d-8da8-1a8cad03792a/`.
`rollback-reference.sql` is an operator reference, not an executed or automatically
approved rollback. It restores the old function/ACL and removes only the new
contracts, index and two ledger entries; it does not delete message rows.
It is not a full database backup or a demonstrated restore exercise.

Before activation: obtain the requested exact two-file staging approval, recheck
the target/baseline and candidate hashes, apply the pair atomically with bounded
lock/statement timeouts, and then perform the remaining A06 contract tests.
This describes use of this evidence package, not a new project plan.
The approval question was submitted in this task; no response had arrived at this delivery.

## Deployed Source And Operations

[Read-only source and operations evidence](verification/a06-staging-preflight-2026-09-28/read-evidence.json):

- 22/22 expected Edge Functions are deployed and active, all at version 1.
- The explicit staging download yields 22 entry files and two shared files.
  All 24 files are byte-identical to the local source.
- A separate download of `process-account-deletions` confirms its own entry file
  and both shared files, 3/3 byte-identical. Its entry hash also matches the
  [earlier A05 worker source proof](verification/account-deletion-worker-source-2026-09-28.json).
- The combined download can overwrite shared paths. It does not independently prove
  each of the other 21 deployments' shared-file snapshots or compiled bundles.
  Remote dependencies, deployment configuration and live execution are not proven by source equality.
- All eight buckets are configured private, with 10 MiB limits and explicit MIME lists.
  This is not a substitute for ordinary-user/non-owner signed-media tests.
- `pg_cron` is present but has zero jobs. No account/media-worker heartbeat rows and
  no passed account-worker activation records are present. Scheduled execution is not ready.
- Six retention rules remain draft. There are zero due account-deletion requests.
  No schedule or retention decision was made during this read-only task.

The first function-inventory attempt was blocked by the local child-process sandbox.
The same explicit staging read succeeded with scoped tool permission. The CLI also
needed permission for its local telemetry file. Neither action deployed anything.

## Tool Verification And Limits

- `scripts/stage-chat-package-safety-check.cjs`: 22/22 local checks pass.
- `scripts/supabase-stage-chat-package.cjs`: 20/20 real staging metadata checks pass.
- `scripts/a06-stage-read-evidence.cjs`: source hashes and metadata collected without writes.
- New preparation tooling refuses production, another project/pooler, missing TLS CA,
  extra CLI arguments, extra pending migrations, changed dependency signatures,
  unexpected pre-existing candidate objects and unsafe table/column permissions.
- Database reads use a read-only transaction and the single-statement extended protocol.
  No test accounts or files were created remotely, so there is no fixture-cleanup claim.

A06 remains **DELLEVERT**. Activation and live two-account/concurrent message tests,
report/reaction/media boundaries and the other named A06 acceptance cases remain in
`PLAN.md`. Worker credential/runtime/scheduler acceptance stays under A06/C05 and
retention decisions under H01. This is not M1 completion, production approval or a
physical-device result.

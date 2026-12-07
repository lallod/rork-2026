# A05 Evidence: Bounded Permanent Deletion

Date: 28 September 2026. Delivery evidence, not a new work queue.
[PLAN.md](../PLAN.md) remains the only plan. This follows the
[export/pause/deletion-request proof](kurdlove-account-lifecycle-evidence-2026-09-28.md)
without rescanning completed app or storage work.

## Execution Boundary

The existing `process-account-deletions/index.ts` was executed unchanged through
the repository's TypeScript source harness. Its media reads, storage removals,
Auth deletion and queue completion called the real staging services, using the
installed Supabase SDK. This is a **local worker-code integration test against
staging**, not an invocation of the deployed Edge Function or its scheduler.

The shared deployed endpoint claims a batch and has no single-account selector.
To keep the test bounded, the harness validates every outgoing data request:
only the test owner/asset, exact generated storage paths, exact Auth UUID and
exact deletion-request UUID are allowed. Unknown hosts, methods, routes, filters,
prefixes and foreign identities are rejected before network access.

Queue claims run the actual `service_claim_account_deletions(1)` SQL function
under `service_role`, inside a transaction. The returned identity/cardinality
must match the current test state before commit. Any unexpected claim rolls back
before storage/Auth calls. Only the known fixture's hold/schedule is changed;
no global rule, schema, job, permission or production setting is changed.

The harness captures heartbeat output locally, so a local source test cannot
create a false deployed-worker health signal. It supplies a random in-memory
internal secret and denies the fallback admin branch; this does not test deployed
worker credentials or administrator MFA, and does not create a new admin.

## Result

[Staging result](verification/account-deletion-worker-staging-2026-09-28.json):
37/37 assertions PASS, including the 26 lifecycle prerequisites reused from the
previous probe and 11 worker-specific assertions. Run
`87353769-96c5-4b6b-9b8a-bca1b524f6fe`, 19:08:05-19:08:14 UTC.

| State | Actual result |
| --- | --- |
| Future schedule | Nothing claimed, no Storage/Auth mutation |
| Past schedule with fixture hold | Nothing claimed, no Storage/Auth mutation |
| Hold cleared and due | One fixture claimed, original plus two variants removed, Auth identity deleted, queue completion recorded |
| Independent readback before teardown | Zero matching Auth users, sessions, profiles, media assets, variants, push devices and storage objects; queue completed with `worker_completed_at` and `files_removed=3` |
| Separate control account | Its Auth identity, profile, media asset and independent storage object all remained present |
| Replay after completion | Nothing claimed; no additional destructive calls |
| Final test cleanup | Control fixture removed by teardown; both fixtures independently checked for zero remaining identity/profile/media/push/object rows |

The observed order was media/variant reads, storage removal, Auth deletion, then
queue completion. The subject's zero counts and completed worker receipt were
checked **before** teardown, so cleanup cannot turn a failed worker into a pass.
Two ordinary disposable accounts and four tiny image objects were used. Existing
users and the one administrator were not targeted. No email, push notification,
deployment, commit, push or publication was performed.

Existing audit/consent/deletion evidence can retain hashes and unlink direct user
references. Zero fixture identity/media counts do not mean every retained evidence
row, backup or external export has been erased, or legally approved for retention.

## Supporting Checks

[Source identities and test summary](verification/account-deletion-worker-source-2026-09-28.json)
record the dirty tree at Git base
`69f658380854e2dad909d1345e044c22c5ed9fb8`. Node 22.13.0 and Supabase SDK 2.111.0
were used, not the deployed Deno runtime/dependency resolution.

- Nine new worker-probe guard cases passed, including rollback of foreign or
  unexpected claims, strict path/owner boundaries and refusal of missing fixtures.
- Five lifecycle target guards passed, including the new explicit worker-write
  requirement. Tests use the existing in-process Node runner setting.
- Twelve existing worker/media source cases passed. They include storage failure
  preventing Auth deletion/completion, claim failure, unauthorized requests and
  preservation of foreign files. These failure cases use simulated services;
  service faults were not injected into staging.

No product defect was reproduced in this bounded pass, so worker/backend source
was not changed. The new code is verification tooling, not a new deletion path
available to users.

## Acceptance Disposition

The named A05 permanent-deletion **code/service integration** now has positive
and independent afterread evidence. Missing rendered account actions remain the
next A05 step; H01 still owns retention decisions. The deployed function identity,
credential boundary and scheduled dispatch remain deployment/operations evidence
to coordinate with A06/C05, not a reason to rebuild the tested worker.

Changing the fixture schedule simulates eligibility; no real 30-day waiting period
or clock passage was tested. Physical local cleanup, share sheets, process death,
backup/restore and installation boundaries remain the existing T tests.

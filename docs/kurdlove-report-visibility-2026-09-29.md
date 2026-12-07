# A06: Report Target Availability

Date: 2026-09-29. Status: **activated in staging; 101/101 Auth/HTTP afterchecks passed**.
Existing A06/H03 scope only. No new plan, full scan or production change.

## Finding

Ordinary comments, answers and service reviews require available parent content
before a pending report can be created. The synthetic equivalents checked the
child's availability but not its parent. A normal reporter could create a pending
case for an AI comment, answer or review while its parent was paused or hidden.
This is one report-target consistency defect, reproduced in six combinations,
not six separate vulnerabilities. No unauthorized content disclosure or real
admin action was demonstrated.

[Baseline](verification/a06-report-visibility-2026-09-29/baseline-results.json):
run `1fe7895d-148a-4d2e-9524-060318b9ed74`, **108 diagnostic checks**, including the
six expected reproductions. Completed `2026-09-29T16:16:50.934Z`.

## Candidate

- `supabase/migrations/202609290007_report_synthetic_parent_guards.sql`
- SHA-256 `43f4f79b79fada26e88b3503b14aebd846086ebd108c6eb5cfe5e2bb0fb681b1`
- Adds only `guard_report_synthetic_parent()` and `reports_synthetic_parent_guard`.
- New pending AI comment/post_comment, answer and service_review reports require
  an available parent of the corresponding post, question or service type.
- Null, wrong-type, paused or hidden parents are denied. Parent actor availability
  is checked through the existing visibility helper.
- Existing unchanged reporter/target identities bypass the new check during
  later case handling. No historical cases or source content are rewritten.
- Ordinary targets and real replies on AI content keep their existing guards.
- Empty search path; no public/anon/authenticated/service-role RPC grant. No caller
  privilege bypass for new pending cases. Existing RLS and moderation guards remain.
- Shared AI readers and other interaction functions are not changed.

## Verification

[Local SQL tests](verification/a06-report-visibility-2026-09-29/local-results.tap):
**36/36 entries**, including 34 PostgreSQL trigger subtests. Both comment aliases,
parent type/status/visibility/actor, missing parent, ordinary targets, privileged
inserts, historical review, retargeting and RPC ACL tested in a minimal database.
Local grants deliberately permit writes to isolate the new trigger; they are not
a claim of live admin or full-schema acceptance.

[Candidate staging results](verification/a06-report-visibility-2026-09-29/results.json):
run `0b0a9509-d28c-4811-9e66-60c347fd0ba5`, completed
`2026-09-29T16:20:13.197Z`, **126/126**. SQL applied only inside a rolled-back
transaction. Includes ordinary approved/pending/rejected/deleted posts, both
comment labels, questions, answers, stories, events, providers, services and
reviews; unavailable ordinary parents/owners/contributors; eight AI activity kinds
with paused/hidden targets and paused actors; the six reproduced parent cases;
absent/wrong parents; continued handling of existing own fixture cases.

Three fresh ordinary accounts, nine ordinary content records, one transaction-only
AI profile copied from an existing template and eight AI activity fixtures.
The copy retains a reference to existing synthetic photo metadata but no photo,
Storage file or existing AI profile was modified. Report inserts explicitly switch
to an ordinary role and claims. Fixture setup uses privileged access; these are
PostgreSQL contract checks, **not Auth/HTTP, native UI or actual admin acceptance**.

[Before](verification/a06-report-visibility-2026-09-29/before.json) and
[after](verification/a06-report-visibility-2026-09-29/after.json) match:
`4fced6248e9bf1989cc04d8a7e91eb2cc3e42635a8eb454604a5566272a5f3f1`.
Core state is `032cf0d1ff1073d77b4bea1ed871ad8b8bf2c4db13eb98b382daa8369854c78f`.
Six additional touched tables augment the previous 30-table fingerprint. Separate
connection verifies rollback, unchanged schema/data/MFA/flags/ledger, no new helper
and zero test-account/report/AI residues.

[Candidate snapshot](verification/a06-report-visibility-2026-09-29/candidate.json):
`6c83c0192cd42f15c7759f5997559ae244a03d8d05114cb178033e4f4af38fd2`.
Only the two nested captures of the new trigger differ; function definition/ACL
are separately recorded. [Probe safety tests](verification/a06-report-visibility-2026-09-29/safety-results.tap)
pass **3/3**. Exact staging project/host, verified TLS, pinned baseline/SQL,
transaction timeouts and an exclusive test lock are enforced.

Two setup errors preceded the complete baseline, not product defects:
[invalid profile enum](verification/a06-report-visibility-2026-09-29/fixture-status-error.json)
and [missing privileged fixture claim](verification/a06-report-visibility-2026-09-29/fixture-role-error.json).
Both runs rolled back and passed independent unchanged-state/residue checks.
The corrected baseline and candidate each passed their first complete run.

## Activation Boundary

[Exact package](verification/a06-report-visibility-2026-09-29/candidate-package.json),
[source manifest](verification/a06-report-visibility-2026-09-29/source-manifest.json)
and [rollback reference](verification/a06-report-visibility-2026-09-29/rollback-reference.sql)
were prepared before activation. The earlier candidate state was **179 active /
180 local migrations**. That pending activation is now completed as recorded below.
No production, existing administrator/MFA, switches, workers, schedule, payment
provider or publishing changes were performed.

## Approved Activation And HTTP Aftertest

The owner's **Neste** directly followed the exact single-file staging approval
question. Only the unchanged 202609290007 package was activated. No broader or
production approval was inferred. [Approval record](verification/a06-report-visibility-2026-09-29/activation/approved-package.json).

[Activation receipt](verification/a06-report-visibility-2026-09-29/activation/receipt.json):
run `b9263612-174f-421c-b86e-679d6da15583`, completed
`2026-09-29T16:27:44.926Z`. Source/rollback hashes and the baseline were checked,
including a second state check under locks on all 36 tracked tables, flags,
Storage buckets and the migration ledger. One SQL file and one ledger entry were
committed together after saving precommit acceptance. Independent readback confirms
the tested candidate and unchanged existing data. **180 active / 180 local migrations**.
Post-activation core snapshot:
`b9cdcc7e48237b9883b5d1bfcc1371b179422466ef8d957041d0a1c030e16aa4`.

[Actual Auth/HTTP results](verification/a06-report-visibility-2026-09-29/http/results.json):
run `55ec6aaf-cab9-4c7f-b4a5-79818f4aede6`, completed
`2026-09-29T16:28:36.036Z`, **101/101**, first remote run.

- Two ordinary Auth accounts with actual JWTs and the app's `createLiveReport`.
- Both comment aliases, answers and service reviews; raw/prefixed target IDs.
- Direct and app rejection for paused/hidden parent, paused parent actor, missing
  or invalid parent, hidden/paused child. Restored parent allows new reports again.
- Rejected attempts create no reports. Own receipts remain readable; outsider,
  anonymous reads and reporter impersonation are denied.
- Privileged handling of own fixture cases remains possible with unchanged target
  IDs after parent availability changes. This is not actual admin UI acceptance.

Two separate synthetic fixture actors, three parent/child pairs and one invalid
parent fixture were created and removed. Existing AI data were not modified. Both
ordinary accounts and reports were also removed, with zero independently checked
residues. Full before/after fingerprints match:
`a601f6255889050b972252c0b0c24210459b4d19c7ee3008d9d23a31c3e6e5e4`.
The account wrapper is a fixture adapter; native screen and account-lifecycle
acceptance are not claimed. The invalid-parent HTTP fixture is also hidden;
wrong-type rejection independent of visibility is covered by the local SQL tests.

[Activation safety](verification/a06-report-visibility-2026-09-29/activation/safety-results.tap)
**6/6** and [HTTP safety](verification/a06-report-visibility-2026-09-29/http/safety-results.tap)
**8/8** pass. [Aftertest source manifest](verification/a06-report-visibility-2026-09-29/http/source-manifest.json)
pins 14 relevant sources. No failed remote activation/aftertest or SQL changes in
this delivery. This package has no remaining H03 activation or aftertest step.

Availability proof here is not a new policy for reporting after blocking, private
audiences, expired stories, profile photos/verifications or paid listings. Those
uncovered report-policy edges and later A06 items remain in the sole `PLAN.md`.
Completed ID/alias, private-chat, evidence and reviewer-field packages stay delivered.

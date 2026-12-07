# A06: Internal Report Fields

Date: 2026-09-29. Status: **activated in staging; 38/38 real Auth/HTTP afterchecks passed**.
Evidence for existing A06/H03 criteria, not a new plan or full scan.

## Reproduced Boundary

A normal reporter could populate `resolution_note`, `resolved_at` and
`target_snapshot` when inserting a pending report. These are internal moderation
fields, not fields sent by the app's `createLiveReport`. Admin loads these fields
and displays the resolution note. A forged note/date/snapshot can therefore be
stored beside a real complaint. No actual admin review or unauthorized disclosure
was exercised. Three affected fields are one missing field-ownership boundary,
not three independent security defects.

[Baseline](verification/a06-report-moderation-fields-2026-09-29/baseline-results.json):
10/10 diagnostic checks, including three expected reproductions. Run
`ccdfd1cd-d89f-4e35-9417-3a9af8247342`, finished `2026-09-29T14:15:23.411Z`.
Two fresh ordinary profiles and reports existed only inside a transaction.
Rollback and independent readback confirmed no residues or existing-data changes.

## Exact Candidate

- File: `supabase/migrations/202609290006_report_moderation_field_guards.sql`.
- SHA-256: `074178e5501a6664e935303a94d67b27345a0dd5238d914c94ed6bac2fe22e2b`.
- Adds only `guard_report_moderation_fields()` and `reports_moderation_fields_guard`.
- Ordinary inserts must leave reviewer fields empty and the snapshot as `{}`.
- Ordinary updates cannot change note, resolution time, resolver or snapshot.
- Database owner, service role and the existing admin predicate retain authorized
  moderation behavior. The invoker's effective role is used, not `session_user`,
  so an owner connection executing `SET ROLE authenticated` does not bypass it.
- Existing unchanged internal data is retained; no historical rows rewritten.
- Existing report target, user-binding, evidence, status and RLS guards remain.
- No new RPC grants or application/UI changes. No admin accounts created.

`resolved_by` already requires an active admin reference in an existing guard.
The new rule also makes it reviewer-owned; no existing admin ID was used as a
test target. Admin predicate behavior is simulated only in isolated local tests.

## Verification

[Local results](verification/a06-report-moderation-fields-2026-09-29/local-results.tap):
18/18 Node test entries, including 15 actual PostgreSQL trigger subtests. Covers
ordinary inserts/updates, null/array/string JSON, anonymous injection, privileged
review, unchanged historical metadata, local admin-predicate behavior and denied
RPC access. The minimal schema deliberately grants writes to exercise the guard
independently of RLS; it does not claim full schema or live admin acceptance.

[Staging candidate](verification/a06-report-moderation-fields-2026-09-29/results.json):
17/17 checks on `jajzwkfwuoxkvisvznet`, run
`fa9815d6-abf3-4ebf-8188-84ad52c8221c`, finished `2026-09-29T14:18:14.794Z`.
All three reproduced field injections denied; ordinary submissions accepted and
privileged review of own fixture preserved. Candidate applied only inside the
rolled-back transaction. Both remote runs passed first time.

- [Before](verification/a06-report-moderation-fields-2026-09-29/before.json):
  `748e3eb3ac6810be44c6f97430f18f4a6a0d98881282ea4ed51bb64f4d23367e`.
- [Candidate](verification/a06-report-moderation-fields-2026-09-29/candidate.json):
  `b0ef0640f9f435ba1c5082064910b6585138f2bbd6efca38920f4fbda852bb63`.
- [After](verification/a06-report-moderation-fields-2026-09-29/after.json) equals
  before, including existing data fingerprints in 30 tables, ledger and flags.
- New helper definition/ACL is captured in the candidate result. Separate
  after-read confirms the helper no longer exists and all fixture counts are zero.
- Verified TLS, exact staging host/reference, pinned baseline and SQL hash,
  transaction timeouts, exclusive probe lock and rollback-only invocation.
- [Source manifest](verification/a06-report-moderation-fields-2026-09-29/source-manifest.json)
  records six inspected/tested sources.

## Approved Activation And HTTP Aftertest

The owner's **Neste** directly followed the exact single-file staging approval
question. Only the unchanged SQL candidate above was activated; no production
or broader migration approval was inferred. [Approval record](verification/a06-report-moderation-fields-2026-09-29/activation/approved-package.json).

[Activation receipt](verification/a06-report-moderation-fields-2026-09-29/activation/receipt.json):
run `eee0cd9c-f7be-4024-8c52-04c857011be6`, completed
`2026-09-29T15:08:11.687Z`. Source and baseline checked before and under locks;
exact SQL and ledger entry committed together, after saving precommit acceptance
evidence. Independent readback confirmed the tested candidate and unchanged
existing data in 30 tables. New helper definition and ACL also matched the
rolled-back candidate. No uncertain commit retry was needed.

Activated core fingerprint:
`3de2fbb01371c800d828cd6c6c8877f5b5fdc3d7529ff6564da437822105abe0`.
[Activation safety tests](verification/a06-report-moderation-fields-2026-09-29/activation/safety-results.tap): 6/6.

[HTTP aftertest](verification/a06-report-moderation-fields-2026-09-29/http/results.json):
38/38 passed on the first remote run, `f4c38dc8-5202-4f0b-91e6-4d5d9e174249`,
finished `2026-09-29T15:08:48.238Z`. Three fresh ordinary hidden profiles acquired
actual Auth sessions. The app's real `createLiveReport` and alias helper submitted
profile/post reports using Supabase SDK calls; the publication-account wrapper
remains a fixture, not a native screen or account-switch test.

- Normal app reports and explicit empty internal fields accepted.
- Notes, dates, forged JSON objects/arrays/strings, empty notes and combined
  injections denied with the new field-ownership error.
- A member cannot assign a resolver. No existing admin ID was used as a target.
- Direct PATCH cannot alter pending or fixture-reviewed records; independent
  reads confirm stored reviewer fields remain intact.
- Privileged database review of an owned test report succeeds. This is not
  acceptance of a live admin/MFA action; that remains C03.
- Own receipts readable; other users/anonymous readers and impersonation denied.
- No injected metadata persisted. All three Auth users, sessions, profiles,
  reports, the test post and associated account data removed.
- Independent readback confirms unchanged existing data, identities/MFA, flags,
  grants, schema and ledger after cleanup. No Storage files or worker actions.

[HTTP safety tests](verification/a06-report-moderation-fields-2026-09-29/http/safety-results.tap): 6/6.
[Source manifest](verification/a06-report-moderation-fields-2026-09-29/http/source-manifest.json): 14 sources.
[Before](verification/a06-report-moderation-fields-2026-09-29/http/before.json)
and [after](verification/a06-report-moderation-fields-2026-09-29/http/after.json)
share fingerprint `032cf0d1ff1073d77b4bea1ed871ad8b8bf2c4db13eb98b382daa8369854c78f`.

Before any remote run, local syntax checking caught an escaped JSON literal in
the new test; it was replaced with a parameterized value. Source review also
aligned both sides of the PATCH readback comparison. These were test harness
corrections, not product defects or candidate SQL changes.

## Remaining Boundary

179 active / 179 local migrations. This package has no remaining staging
approval, activation or HTTP-aftertest step. Production, existing admin/MFA,
feature flags and schedules are untouched. No publication. The saved rollback
reference was not executed.

Private report membership and user binding remain delivered; their tests are
not restarted. Other report/content/alias boundaries, reactions, locked identity,
last RSVP slot and worker/server access remain in A06's existing remainder.
Live admin actions remain C03; native acceptance remains under the T criteria.

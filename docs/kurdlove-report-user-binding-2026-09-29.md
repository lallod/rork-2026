# A06: Report User Binding

Date: 2026-09-29. Status: **activated in staging; 37/37 real Auth/HTTP afterchecks passed**.
Evidence for the existing A06/H03 criteria, not a new plan or full scan.

## Reproduced Defect

A normal account could submit a report with an exact `target_id` but an unrelated
`target_user_id`. The database accepted this for profile/person/user aliases and
for a post. Admin loads the linked user's profile independently and uses that
association in case filtering, so this can attribute a report to the wrong user.
This does not establish unauthorized message/media disclosure or an executed
admin moderation action. The four reproductions share one missing binding rule.

[Baseline](verification/a06-report-user-binding-2026-09-29/baseline-results.json):
18/18 diagnostic checks including expected defect reproductions. Run
`8ba88b21-4a08-4a27-9f8d-d26b84b5af83`. Three fresh ordinary fixture accounts,
one public approved post and reports were transaction-local and rolled back.
An aggregate check found zero existing linked reports and zero incompatible
associations in staging; no existing report data was rewritten.

## Exact Candidate

- File: `supabase/migrations/202609290005_report_user_binding.sql`.
- SHA-256: `c3ac7b24e783efecfc02586780eebdf6aac97299f9714a34a2a88e68f063f2f4`.
- Adds only `guard_report_user_binding()` and `reports_user_binding_guard`.
- A non-null user association must match the exact profile/person/user target.
- Other content reports keep a null optional link, matching the existing app
  contract. No new content-owner resolution or frontend behavior introduced.
- Valid inserts, clearing optional associations and `ON DELETE SET NULL` remain
  supported. Privileged writes cannot introduce mismatches either.
- Historical unchanged identities remain reviewable, with no silent repair of
  old data. Existing target immutability, visibility, membership and RLS remain.
- No executable RPC granted to anonymous, authenticated or service roles.

## Verification

[Local results](verification/a06-report-user-binding-2026-09-29/local-results.tap):
27/27 Node test entries (24 PostgreSQL trigger subtests and three parent/tool
tests). Actual candidate executed in PGlite with a minimal schema. Includes
nullable IDs/types, case variants, content types, authenticated/privileged writes,
updates, historical no-op review, FK deletion and denied RPC privileges.
This minimal fixture does not re-prove the complete RLS or admin workflow.

[Staging candidate](verification/a06-report-user-binding-2026-09-29/results.json):
25/25 checks, run `f6c0abb5-9f5c-4bf9-a29e-7e971a99e610`, finished
`2026-09-29T10:47:59.877Z`. Uses real staging PostgreSQL roles and JWT claims,
not an actual Auth HTTP session. Only the exact helper/trigger changed inside
the transaction, then all changes were rolled back.

- [Before](verification/a06-report-user-binding-2026-09-29/before.json):
  `9772b57eda7551cf4c965213ba914858c3e20b12577740785b03f56c6fa5967d`.
- [Candidate](verification/a06-report-user-binding-2026-09-29/candidate.json):
  `b0b48ecfa10fe9034a74f73702f273a863432c42c4dc913f9015306f8236dc8f`.
- [Independent after-read](verification/a06-report-user-binding-2026-09-29/after.json)
  equals before: existing data fingerprints in 30 tables, schema and ledger unchanged.
- Zero fixture Auth users, profiles, posts or reports remained. No Storage files.
- Verified TLS, pinned staging project/host, source/baseline hashes, timeouts and
  exclusive transaction lock. Probe cannot accept an activation argument.
- [Source manifest](verification/a06-report-user-binding-2026-09-29/source-manifest.json)
  records the candidate, tests and inspected client/admin sources.

Both baseline and candidate passed on their first remote run. A local attempt
to capture TAP through a child process was blocked by the known `spawn EPERM`
environment restriction; running the same test directly produced the saved
passing TAP. No product change was made for that tooling issue.

## Approved Activation And HTTP Aftertest

The owner's **Neste** directly followed the exact single-file staging approval
question. Only the unchanged candidate above was activated, with no production
or broader migration approval inferred. [Approved package](verification/a06-report-user-binding-2026-09-29/activation/approved-package.json).

[Activation receipt](verification/a06-report-user-binding-2026-09-29/activation/receipt.json):
run `0d8d7790-6b5f-4d65-8e50-26447a009315`, completed
`2026-09-29T13:34:36.496Z`. Source manifest and exact baseline checked before and
under locks. Candidate SQL and ledger entry committed together, with acceptance
evidence saved before commit and independent readback afterward. Existing data
in 30 tables remained unchanged. No uncertain commit retry was needed.

Activated core fingerprint:
`d972de9e38527930b0ef68fad04f67a4791e6b0f476f2a86623cae787dd025c8`.
[Activation safety tests](verification/a06-report-user-binding-2026-09-29/activation/safety-results.tap):
6/6. A duplicated nested path in the local activation test fixture was corrected
before activation. No candidate SQL change or failed remote activation occurred.

[HTTP aftertest](verification/a06-report-user-binding-2026-09-29/http/results.json):
37/37 passed on the first remote run, `ceeeadf1-ab5e-4c0a-8faf-e1ac9c2f184a`,
finished `2026-09-29T13:35:04.287Z`. Three new ordinary hidden accounts obtained
real Auth sessions. The actual app `createLiveReport` and alias helper submitted
profile and post reports through the Supabase SDK. The publication-account
wrapper is a fixture, so this is not a native-screen or account-switch UI test.

- Correct exact and optional profile/person/user associations accepted.
- Profile and post app submissions retain the intended optional user link.
- Wrong associations to self/another user and non-null content links rejected.
- Ordinary PATCH cannot reassign stored reports; original data independently read back.
- Own receipts readable, other users and anonymous readers denied.
- Reporter impersonation, anonymous submissions and raw prefixed UUID rejected.
- No mismatched reports or outsider submissions persisted.
- All three Auth users, sessions, profiles, test reports/post and associated
  account data removed. Independent before/after comparison proves existing data,
  MFA, schema, ledger, grants and flags unchanged by testing.
- No Storage files, existing admin action, production, worker or schedule changes.

[HTTP safety tests](verification/a06-report-user-binding-2026-09-29/http/safety-results.tap):
6/6. [Source manifest](verification/a06-report-user-binding-2026-09-29/http/source-manifest.json)
contains 14 sources. [Before](verification/a06-report-user-binding-2026-09-29/http/before.json)
and [after](verification/a06-report-user-binding-2026-09-29/http/after.json)
share fingerprint `748e3eb3ac6810be44c6f97430f18f4a6a0d98881282ea4ed51bb64f4d23367e`.

## Remaining Boundary

178 active / 178 local migrations. This package has no remaining staging approval,
activation or HTTP-aftertest step. No production, admin/MFA, feature flags or
schedule changed. The saved rollback reference was not executed.

Other report visibility/raw-ID/alias boundaries, reactions, locked identity,
last RSVP slot and remaining server/worker access stay within A06's existing
remainder. This evidence does not close those, C03 live admin actions or native
device acceptance. Previously delivered packages are not reopened.

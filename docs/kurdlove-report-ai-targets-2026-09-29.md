# A06: AI Report Target IDs And Aliases

Date: 2026-09-29. Status: **95/95 actual Auth/HTTP checks passed in staging**.
Evidence for the existing locked A06 scope, not a new plan or full scan.
No application or database defect reproduced in this selection; no migration,
production change, deployment or new approval needed.

## Verified Boundary

- App `createLiveReport` and the actual `rawSyntheticActivityId` implementation
  submit both raw UUIDs and `ai:` aliases to the exact intended record.
- Twelve target labels: profile, person, user, post, comment, post_comment, story,
  question, answer, event, service and service_review. The three profile aliases
  address the same disclosed synthetic profile; both comment labels address the
  same synthetic post comment.
- All 24 raw/prefixed submissions retain the authenticated reporter, exact type
  and raw target UUID. Synthetic targets have no false real-user association.
- Wrong profile/content classification, missing UUIDs for every tested label,
  unsupported type and direct unnormalized database aliases are rejected.
- Nine hidden simulation activity kinds cannot be reported as public posts.
  This tests rejection, not each independent visibility predicate in isolation.
- Own receipt reads work; another account and anonymous reads do not. Anonymous
  submissions and reporter impersonation are denied.

## Evidence

[HTTP results](verification/a06-report-ai-targets-2026-09-29/results.json):
run `8c4560a2-9afa-4109-b968-f5c85ea9d54d`, completed
`2026-09-29T16:08:30.564Z`, **95/95**, first remote run.
Two fresh ordinary hidden Auth accounts, real JWTs and PostgREST requests.
The app account wrapper is supplied by the fixture harness; this is not a native
screen, publication-account lifecycle or admin UI acceptance test.

Existing disclosed AI targets were selected read-only. Only new fixture accounts
and their reports were written. No existing AI status, content or settings changed.
Both accounts and all reports were removed. Independent residue checks show zero
Auth users, sessions, profiles, reports, messages, posts, blocks and consents.

[Before](verification/a06-report-ai-targets-2026-09-29/before.json) and
[after](verification/a06-report-ai-targets-2026-09-29/after.json) fingerprints match:
`032cf0d1ff1073d77b4bea1ed871ad8b8bf2c4db13eb98b382daa8369854c78f`.
Existing data fingerprints in 30 tables, report guards, grants, ledger, flags and
MFA remain unchanged. Still **179 active / 179 local migrations**.

[Harness safety tests](verification/a06-report-ai-targets-2026-09-29/safety-results.tap):
**8/8**, including all 24 actual app serialization combinations. Guards restrict
the project, TLS, routes, credentials, test identities and cleanup. AI target IDs
are separately registered from writable fixture report IDs. Service privilege
is limited to fixture Auth creation and identity-validated deletion.

[Source manifest](verification/a06-report-ai-targets-2026-09-29/source-manifest.json)
pins the inspected/tested source files. Production, existing administrator/MFA,
Storage, feature switches, workers, schedules and external providers were untouched.

## Remaining Boundary

The raw-ID/alias submission contract above is closed. Nonprivate report target
availability across deleted, hidden, blocked and parent-content states is not
fully covered by this selection, including AI availability transitions. Physical
report-screen interaction and actual admin handling remain separate T/C03 proof.
Other A06 items remain only in `PLAN.md`; completed packages are not reopened.

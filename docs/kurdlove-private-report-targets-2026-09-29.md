# A06: Private Report Target Membership

Date: 2026-09-29. Status: **activated in staging; 56/56 HTTP afterchecks passed**.
This is delivery evidence for the existing A06/H03 criteria, not another plan.

## Reproduced Boundary

The activated `is_visible_moderation_target` checks existence and content/account
state for conversations and messages, but not whether the reporter participates.
The ordinary insert policy binds `reporter_id` to the caller; it does not bind
that caller to the private target. A normal nonmember who knows an exact UUID can
therefore insert a report for a conversation/message that RLS prevents them from
reading. This does **not** demonstrate disclosure of the message body or files.
The two reproductions are manifestations of one missing participation check.

[Baseline evidence](verification/a06-report-targets-2026-09-29/baseline-results.json):
25/25 diagnostic checks, including the two expected vulnerability reproductions.
Run `6a293668-3432-4c73-96ee-4ba248af97d0` used three fresh, ordinary profiles and
one private conversation/message. Other users, administrator and production were
not used as targets. Only transaction-local data was written; rollback and a
separate connection confirmed unchanged data and zero residues.

## Exact Candidate

- File: `supabase/migrations/202609290004_private_report_target_membership.sql`.
- SHA-256: `3be5eb125b7ecaacc27ed8a37f7e0cea2fb230468a3b1324bfbc27813304138e`.
- Adds only `guard_private_report_target_membership()` and the
  `reports_private_target_membership_guard` trigger.
- New private reports must name a reporter who belongs to the exact conversation;
  message references resolve to their own conversation on the server.
- No caller/admin/service-role bypass in the new membership condition. A service
  can submit on behalf of a participating reporter, not manufacture participation.
- Existing reports with unchanged identity remain maintainable after membership
  changes. Existing identity, evidence, moderation and read policies are preserved.
- Blocks do not remove a participant's ability to report abuse. Other content
  types continue through their existing guards. No global visibility helper changed.
- No existing rows rewritten, no grants to client roles, no client/UI change.

## Verification

[Local results](verification/a06-report-targets-2026-09-29/local-results.tap):
32/32 Node test entries (30 trigger subtests plus two parent/tool tests). PGlite
executes the actual candidate, with a minimal fixture for RLS. These tests do not
claim to prove the entire production visibility/cleanup schema. They cover both
members, outsiders, unknown/null targets, impersonation, anonymous calls,
privileged inserts, retargeting, retained cases and unaltered nonprivate dispatch.

[Staging candidate results](verification/a06-report-targets-2026-09-29/candidate-results.json):
37/37 checks on staging `jajzwkfwuoxkvisvznet`, run
`24bcf6b2-924a-4d18-9313-8d97b2fa85f2`, completed `2026-09-29T10:24:57.926Z`.
The actual migration was applied **inside a rolled-back transaction only**.
The checks also cover both block directions, removed membership, exact UUID and
invalid prefixed alias, own report receipts, other reporters' denial, and continued
maintenance of a submitted case. The new function/trigger are the only schema diff.

- [Before](verification/a06-report-targets-2026-09-29/before.json) fingerprint:
  `11075aa878e77460b36bf45d0bad9829655106bc29efe3cf16383ecf6fd55dc9`.
- [Candidate](verification/a06-report-targets-2026-09-29/candidate.json) fingerprint:
  `7793fd6835786bc6b80040620aa52a9e5961a5840627ae8ffdfa6a93da295623`.
- [After](verification/a06-report-targets-2026-09-29/after.json) is identical to before.
- Existing data fingerprints across the previous package's 29 tables plus reports
  are unchanged; new Auth users, profiles, reports and conversations all count zero.
- Verified TLS, explicit staging reference/confirmation, exact candidate hash,
  pinned baseline, timeouts and exclusive contract-probe transaction lock.
- No Auth HTTP/Storage/native acceptance is claimed; no physical files created.

Two probe corrections, not product defects: the first fixture omitted completion
metadata required by `is_real_active_profile`; the first candidate comparison
forgot the same report trigger appears in a nested historical snapshot. Both runs
stopped, rolled back, and independently confirmed unchanged data/zero residues.
Their [fixture](verification/a06-report-targets-2026-09-29/fixture-correction.json)
and [comparison](verification/a06-report-targets-2026-09-29/comparison-correction.json)
receipts are retained. `node --test` child-worker startup hit local `spawn EPERM`;
the same suite ran directly with Node's test API and passed, without that worker.

## Approved Activation And HTTP Aftertest

The owner's **Neste** directly followed the exact single-file staging approval
question. Only the unchanged `202609290004_private_report_target_membership.sql`
was activated. [Approval and manifest](verification/a06-report-targets-2026-09-29/activation/approved-package.json)
retain this context. No production or broader migration approval was inferred.

[Activation receipt](verification/a06-report-targets-2026-09-29/activation/receipt.json):
run `20caadb4-b33d-4bdf-94d9-fab9acaf24f6`, completed
`2026-09-29T10:35:32.782Z`. Exact source, previous source manifest and staged
baseline checked before and under transaction/table locks. The trigger/function
and migration ledger entry committed together once. Independent readback matched
the tested candidate, with existing data unchanged. The activation tool reports
an uncertain commit instead of automatically retrying it.

Activated core fingerprint:
`8d194f13240d96beb38e5b2d4d6d01cd75acb463c666f039d41e1d1cc3615c0a`.
[Activation safety tests](verification/a06-report-targets-2026-09-29/activation/safety-results.tap):
6/6. An initial local harness path was corrected before activation; no SQL or
remote change was needed for that test correction.

[HTTP aftertest](verification/a06-report-targets-2026-09-29/http/results.json):
run `8de68622-ec77-4a5b-b5ed-018054dcd58d`, completed
`2026-09-29T10:35:57.151Z`, **56/56 passed on the first live run**.
Three new ordinary accounts authenticated against real Supabase Auth. The actual
app `createLiveReport` and raw-ID helper ran through the Supabase SDK and guarded
HTTP transport. The test harness supplies the account wrapper; this is not native
UI or a fresh account-switch lifecycle test.

- Both participants submit reports bound to the exact message/conversation.
- Their receipts are readable only to the reporter under the tested ordinary roles;
  outsiders and anonymous requests cannot read reports or private originals.
- Nonmembers fail through the app function and direct REST inserts. Forged
  reporter identities and anonymous writes fail as well.
- Unknown/wrong-kind targets and raw prefixed UUIDs are rejected.
- Direct member updates cannot retarget a report; separate database reads retain
  the exact original target after each attempt.
- Removed members cannot submit new reports. Both block directions preserve the
  participating recipient's reporting ability without admitting an outsider.
- No unauthorized report rows persist.

The three fresh Auth accounts/sessions, profiles, reports, message/conversation,
blocks and consents all have zero residues. Existing rows across 29 prior tables
plus reports match their before fingerprints. [Before](verification/a06-report-targets-2026-09-29/http/before.json)
and [after](verification/a06-report-targets-2026-09-29/http/after.json) match exactly;
schema, grants, flags, ledger, existing identities/MFA and queues are unchanged.
[HTTP tool guards](verification/a06-report-targets-2026-09-29/http/safety-results.tap)
pass 7/7. No physical Storage files were created or removed.

## Remaining Boundaries

177 migrations are active / 177 local. This package has **no pending approval,
activation or HTTP aftertest**. Production, the one existing administrator/MFA,
feature flags, workers and schedules remain unchanged. Actual admin case review
is still C03; native reporting interaction is still a device-test boundary.

This closes neither all report-target types nor the whole A06 reference boundary.
Remaining report/content checks include nonprivate target visibility and target-user
binding, plus remaining AI target/alias contracts. Reactions, locked identity, RSVP
concurrency and worker access remain in the same PLAN.md remainder. Previously
delivered chat/media/sharing packages are not reopened by this finding.

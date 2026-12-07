# A05 Evidence: Export, Visibility And Deletion Request

Date: 28 September 2026. This is delivery evidence, not another plan.
[PLAN.md](../PLAN.md) remains the only work queue. Existing A02-A04 and UI
deliveries were reused rather than rescanned or reimplemented.

Follow-up: the [bounded permanent-deletion integration](kurdlove-account-deletion-worker-evidence-2026-09-28.md)
now verifies the unchanged local worker code against real staging Storage/Auth
and queue services. It supersedes only the missing code/service integration proof
below, not the limits around deployed scheduling, rendered UI, retention or devices.

## Delivered

- Extended the existing [retention reference](kurdlove-device-draft-retention.md)
  to distinguish draft/copy, outbox, history, request, receipt, marker, media,
  export-cache, external-copy and server-evidence lifecycles. No new expiry.
- Added a bounded lifecycle probe, pinned to the established staging project
  `jajzwkfwuoxkvisvznet`. Production and missing/unknown targets are rejected
  before connecting. Read-only preflight is the default; writes require exact
  staging confirmation plus disposable-fixture cleanup opt-in.
- Connected with verified database TLS. Credentials came from the existing
  project-scoped Windows credential entries and are not in reports or source.
- Exercised actual Auth, PostgREST/RLS, Storage and the deployed
  `delete-account-soft` function using two freshly created ordinary accounts.
  SQL/service access was limited to fixture construction, readbacks and teardown;
  export, visibility and deletion-request actions used the subject's own session.
- No production, existing-user, administrator, MFA, policy, schema, worker
  schedule or deployment changes. No commit, push or publication.

## Actual Staging Result

[Final machine-readable result](verification/account-lifecycle-staging-2026-09-28.json):
26/26 assertions PASS, 18:52:47-18:52:53 UTC. Run identity:
`13a78086-2cbb-4c52-9c91-c807cb7c2bb3`.

| Boundary | Observed result |
| --- | --- |
| Ordinary-account baseline | Subject visible to the separate observer through normal profile RLS |
| Export | Own identity and seeded media metadata present; selected internal fields, observer identity and fake push token absent; completed export audit row; immediate repeat rejected by the 15-minute cooldown |
| Pause | Own settings/profile readback `none`; observer receives no profile; original and two variants remain |
| Reactivation | Own readback `everyone`; observer can read profile again; all three media objects remain |
| Self-service deletion | Valid queued receipt with future schedule; closed/hidden profile; push record disabled; Auth sessions removed; old refresh token rejected; observer cannot read profile |
| Queued versus hard-deleted | Auth identity and three storage objects still present while the request is queued. The test explicitly rejects treating this state as completed permanent deletion |
| Fixture cleanup | Exact generated identities and exact three storage paths removed by test teardown; independent counts for Auth, profiles, media assets, variants, push devices and storage objects all zero for both accounts |

The first attempt stopped in fixture setup because a SQL parameter was inferred
as both UUID and text. This was a probe error, not an app regression. Both initial
test accounts were cleaned and afterread before retry. The explicit cast was
corrected; [initial result and cleanup](verification/account-lifecycle-fixture-initial-2026-09-28.json)
are retained rather than hidden. Four temporary ordinary identities were created
across the two attempts. No email was sent. Consent records were explicitly marked
as synthetic QA fixture evidence, not represented as a human's legal acceptance.

Teardown removes the fixture Auth identity using the admin test API. Existing
database triggers can consequently mark a deletion request completed and unlink
direct user references in retained audit/consent evidence. **That is not evidence
that the deletion worker ran, that all retained evidence was erased, or that a
subject hash is legally anonymous.** The general deletion worker was never invoked.

## Local Evidence Reused And Checked

[Local results and source hashes](verification/account-lifecycle-local-2026-09-28.json)
identify the dirty working tree at Git base
`69f658380854e2dad909d1345e044c22c5ed9fb8`; this is not a frozen release build.

| Existing boundary / new probe guard | Result |
| --- | --- |
| New staging-only target/write-confirmation guards | 4/4 |
| Existing edit-profile safety, including Start Over and pause/reactivation | 52/52 |
| Existing server deletion receipt validation and local cleanup boundary | 50/50 |
| Existing export session/account-switch protection | 5/5 |
| Existing native export-cache retention/share lifecycle | 19/19 |

The default Node test subprocess runner was blocked by `spawn EPERM`. The same
four probe guard cases passed in-process with test isolation disabled. No product
workaround was introduced. Native storage/OS boundaries in the isolated suites
remain simulated; actual account actions above were separate real staging calls.

## Retention And Acceptance Limits

All six staging retention-policy rows remain drafts requiring review. Their
observed values are recorded in the data map, not activated or legally approved.
Existing queue behavior, existing 24-hour export-cache grace and existing
seven-day cover eligibility were not changed.

A05 is still **DELLEVERT**. Its remaining acceptance is the controlled delayed
deletion-worker path with original/variant/Auth afterreads, rendered account
actions where not already evidenced, and owner/legal retention decisions under
H01. Physical sharing, restart, backup and device-state checks retain their T-test
boundaries. There is no new local storage implementation task or general scan.

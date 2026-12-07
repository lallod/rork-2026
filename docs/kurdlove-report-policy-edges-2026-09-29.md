# A06: reporting permission and content read boundaries

## Status

**Activated in staging and passed 121/121 actual Auth/HTTP afterchecks.** This is
evidence for the existing A06 remainder, not a new plan. Staging and local source
have 181 migrations. Production, the existing administrator, MFA, feature flags
and schedules are unchanged. The prepared candidate and its rollback evidence
below remain the historical basis for this exact activation.

## Reproduced Findings

The narrow report-policy review found two read-boundary defects, with four
reproductions using unrelated ordinary users:

- Posts and events marked `visibility='private'` remained readable through direct
  table access. The existing policies checked moderation but not audience.
- Approved public events remained readable across either direction of blocking.
  Posts and stories already denied both directions correctly.

These are direct row-read defects, not a report creating new read permission.
The fixtures contained only disposable text. No real user's private content was
retrieved to demonstrate either defect.

[Baseline results](verification/a06-report-policy-edges-2026-09-29/baseline/results.json):
run `0b694af8-cf9e-403a-9f54-844f0bfaf59e`, completed
`2026-09-29T16:39:52.770Z`. Seventeen diagnostic cases and 59 supporting checks;
four read mismatches. **This baseline is not a passing privacy test.**

## Candidate

[Exact SQL](../supabase/migrations/202609290008_content_audience_read_guards.sql)
adds only two restrictive SELECT policies:

- `posts_audience_read_guard`: nonpublic posts are owner/admin-only.
- `events_audience_read_guard`: nonpublic events are owner/admin-only; unrelated
  readers of public events must also pass the existing two-way block helper.

Restrictive policies narrow, rather than replace or broaden, existing grants.
Moderation/deletion rules still apply. Existing ownership, admin permissions,
report guards and report history are not changed. Unknown nonpublic values fail
closed; no follower-only sharing feature is introduced.

SHA-256: `39f95ba607eb41c4e6bdb58f787b30fab74dfee12ec1e3d7cc88990cfd731e26`.
[Package manifest](verification/a06-report-policy-edges-2026-09-29/candidate-package.json)
and [rollback reference](verification/a06-report-policy-edges-2026-09-29/rollback-reference.sql).

## Verification

- [Local SQL tests](verification/a06-report-policy-edges-2026-09-29/local-results.tap):
  **21/21 test entries**, including 19 nested behavioral cases and two parent/tool
  entries. Actual candidate SQL in PGlite; isolated policy/helper fixtures, not a
  complete Supabase stack. Public/private/unknown/null audiences, both block
  directions, owner updates, existing moderation/deletion limits and composition
  without a permissive grant. Admin/service behavior is simulated locally, not
  exercised through the existing live administrator.
- [Probe safety](verification/a06-report-policy-edges-2026-09-29/safety-results.tap):
  **3/3**, staging-only/TLS/rollback guard, separate readback and diagnostic labeling.
- [Candidate staging results](verification/a06-report-policy-edges-2026-09-29/candidate/results.json):
  **61/61 supporting checks**, all 17 read cases match expectations. Run
  `c94ce4f1-8dfb-42c0-bfb4-878aed72b0b8`, completed
  `2026-09-29T16:43:13.740Z`. Real PostgreSQL `authenticated` role and JWT claims;
  no Auth HTTP, signed-URL, UI or native acceptance is claimed.
- Both runs rolled back all fixtures and all candidate changes. Independent
  connections confirmed identical before/after tracked data and schema:
  `7d57a781e955b56317d244beffdb99eb347b9ff4e0f3ca40374d13bda7a58d1e`.
  Zero Auth/profile/report residues. No failed remote probe or setup retry.
- Candidate snapshot:
  `51c801e78bb7f5e73f2f21211e3807f8aba9b0d749ea7cd7783c58bb47c63396`.
  Removing exactly the two restrictive SELECT policies restores the captured
  baseline; no rows, helper functions, grants or migration ledger entries changed.

## Reporting Findings And Limits

The same cases show that reporting a known target does not make that target
readable. Report receipts are private to their reporter and have empty target
snapshots. Expired stories, pending photos, private pending verifications and
pending-review listings stay unreadable. Draft listings cannot be reported.
Reporting after blocking/expiry remains unchanged, so a prior victim can still
submit a known target for moderation.

`profile_photo`, `profile_verification` and `service_listing` are not supported
target choices in `app/report.tsx`; the shared database moderation helper accepts
these identifiers directly. Acceptance can reveal that a known UUID is eligible
for reporting. This probe does not claim resistance to identifier-existence
inference or approve a new user-facing reporting feature. It demonstrates no row
content disclosure through these report receipts and preserves existing behavior.

Other content access paths, child rows, Storage bytes, old signed URLs and
security-definer RPCs are not closed by these direct-row tests. They remain within
the already named A06 server/content-access remainder. No previous media/sharing
package is marked undone by this observation.

## Next Boundary

This package has no remaining H03 activation or aftertest. Follow the existing
A06 remainder: reactions, locked identity, final RSVP slot and uncovered
server/content/worker access. Other read paths remain explicitly excluded above.
No production deployment. Do not restart completed scans.

## Approved Activation And HTTP Aftertest

The owner's **Neste** directly followed the explicit single-file staging
approval question. Only the unchanged 202609290008 SQL was authorized and applied.
[Approval record](verification/a06-report-policy-edges-2026-09-29/activation/approved-package.json).

[Activation receipt](verification/a06-report-policy-edges-2026-09-29/activation/receipt.json):
run `f1350c5d-6688-4f3e-b89e-b0bd301cd821`, completed
`2026-09-29T16:50:52.249Z`. Source, rollback and tested baseline hashes were
verified. The exact SQL and migration record committed atomically after a locked
state recheck and saved precommit acceptance. Independent readback confirms the
two tested restrictive policies and unchanged existing data. **181/181 migrations**.
Core after-activation fingerprint:
`c8d93fab8617cad55eba90eb5070b5dfdc1b66397118b8d2c6d42dc8ae7d024c`.

[Actual Auth/HTTP results](verification/a06-report-policy-edges-2026-09-29/http/results.json):
run `1768a9ff-f660-41cd-86ae-80ab5841b0dd`, completed
`2026-09-29T16:56:12.783Z`, **121/121**, first remote aftertest run.

- Three ordinary Auth users with actual JWTs: owner, reporter and outsider.
- Public post/event/story rows remain readable. Private and unknown `followers`
  audiences fail closed for nonowners; this does not implement follower access.
  Owner reads remain available; anonymous private-row reads reveal no target.
- Both block directions deny the blocked reader, but do not hide public content
  from an unrelated third user or the content owner.
- The actual app report API can still submit known post/event/story targets after
  blocking or expiry, without opening content access. Target IDs and private,
  empty-snapshot receipts are checked; reporter impersonation is rejected.
- Expired story, pending photo, private verification and pending-review listing
  rows stay hidden. These latter DB-only report types are tested by direct HTTP,
  not presented as new app-screen functionality. Draft-listing reports are denied.
- All fixture users, sessions, reports, content, photos, verifications, providers,
  listings, blocks and consent records were removed. Each cleanup independently
  reports zero residues. No Storage object or actual file was created.

Before/after full snapshots are identical:
`8af0e1a11f77d4261d57c181aa137bc6da982bf222af9a4b28ebaff0455cefa9`.
No failed activation/HTTP run, SQL adjustment or existing-admin action occurred.
The app account wrapper is a fixture adapter; this is not native UI or complete
account-lifecycle acceptance. Local simulated admin behavior is not live C03 proof.

[Activation guard tests](verification/a06-report-policy-edges-2026-09-29/activation/safety-results.tap)
**6/6**, [HTTP guard tests](verification/a06-report-policy-edges-2026-09-29/http/safety-results.tap)
**6/6**, and a [16-source manifest](verification/a06-report-policy-edges-2026-09-29/http/source-manifest.json)
are saved with the evidence. Previously delivered report/media packages remain
closed within their documented scope.

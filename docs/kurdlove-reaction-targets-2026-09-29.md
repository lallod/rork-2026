# A06: ordinary reaction target visibility

## Status

**Activated in staging and aftertested: 144/144 actual Auth/HTTP checks passed.**
The owner's next "Neste" approved the exact single-file package after the explicit
staging approval question. Staging now has **185 active / 185 local migrations**;
012 has no remaining activation or aftercheck task.
Production, existing administrator/MFA, feature flags and schedules are unchanged.
This is evidence for A06/H03 in PLAN.md, not a separate work plan.

## Reproduced behavior

The baseline used real staging PostgreSQL with authenticated role and claims,
two transaction-local ordinary member fixtures and approved fixture content.
Both fixtures and every change were rolled back and independently checked.

- New post/comment/story reactions accepted some blocked, private or expired
  targets. The existing guard reused the broader known-target reporting predicate.
- Updating only `reaction` skipped the target guard altogether, including after
  moderation/deletion or blocking. All four ordinary reaction tables were affected.
- 32 overlapping failing scenarios were reproduced across 42 insert/update cases.
  This is **two related write-control defects**, not 32 independent product bugs.
- The baseline's 97 checks validate the probe, positive controls and cleanup;
  they are not 97 passing security acceptance tests.

Direct reads also exposed concrete items within the already-open child-data
read boundary: an unrelated member can still read a comment under a private or
deleted post; answer reads remain available across either block direction.
Those read policies are intentionally unchanged by this write-only candidate.

## Candidate

`supabase/migrations/202609290012_ordinary_reaction_target_guards.sql`

SHA-256: `4f3d6d234f93e566f85e34a93968e25e617257913a02538b93ac07317a672239`.

Only four existing function bodies and their four triggers change. The functions
check the authenticated reaction actor's active-profile contract, the target and
parent moderation/deletion state, both block directions, post audience and story
expiry. Comment/story author visibility follows their existing public-profile
boundary. The guards now run for every update, including reaction-only changes.

Own deletion remains available when the target becomes unavailable. Approved
private-post reactions by the post owner and reactions to answers on anonymous
questions are retained. Reporting, read policies, grants, identities and the
previously delivered reaction-value constraints are unchanged.

## Verification

| Evidence | Result | Boundary |
| --- | --- | --- |
| [Baseline](verification/a06-reaction-targets-2026-09-29/baseline/results.json) | DIAGNOSTIC_COMPLETE, 97 probe checks, 32 reproduced cases | Rollback-only staging, run d8ed9adf-0cce-428f-9b8f-c4b6308f4252 |
| [Candidate](verification/a06-reaction-targets-2026-09-29/candidate/results.json) | 140/140, zero reproduced write failures | Rollback-only staging, run bb8f0aa9-57a3-4d14-8602-c10d73850752 |
| [Local SQL and probe safeguards](verification/a06-reaction-targets-2026-09-29/local-tests.tap) | 47/47 | Actual migration in PGlite; simplified supporting predicates, not live RLS/Auth acceptance |
| [Package](verification/a06-reaction-targets-2026-09-29/candidate-package.json) | PREPARED_NOT_ACTIVATED | Exact source, baseline, candidate and rollback fingerprints |
| [Sources](verification/a06-reaction-targets-2026-09-29/source-manifest.json) | Pinned | Migration, probe and local tests |
| [Activation receipt](verification/a06-reaction-targets-2026-09-29/activation/receipt.json) | APPLIED_AND_READ_BACK | Atomic exact-package activation plus separate readback; run e6b7bc59-fd3e-4ffe-bfba-6b0d3e64f1f6 |
| [Actual Auth/HTTP aftercheck](verification/a06-reaction-targets-2026-09-29/http/results.json) | 144/144 | Three disposable ordinary members; run 9b10bddb-af00-470a-830d-d4e412afd893 |
| [Activation safeguards](verification/a06-reaction-targets-2026-09-29/activation-tests.tap) | 6/6 | Exact source/environment, atomic commit, drift, failure and uncertain acknowledgement |
| [HTTP safeguards](verification/a06-reaction-targets-2026-09-29/http-guard-tests.tap) | 4/4 | Fixture routes, actor/target filters, privileged cleanup and independent readback |
| [Shared HTTP safeguards](verification/a06-reaction-targets-2026-09-29/shared-http-guard-tests.tap) | 7/7 | Reused identity/Auth/transport restrictions; AI routes are excluded by the new wrapper |
| [Delivery sources](verification/a06-reaction-targets-2026-09-29/delivery-sources.json) | Pinned | Activation/aftercheck tools, safeguards and actual app post-reaction source |

The candidate's 140 checks include public insertion, denied insert/reaction-only
update for both block directions, private post, pending/deleted targets,
deleted parent and expired story, plus preserved own removal. Local checks add
separate parent/child authors, inactive actor/author, nonpublic author and the
positive owner/anonymous-question cases. Counts overlap and are not a completion
percentage. All snapshot fingerprints match before/after rollback; fixture
residue is zero. The candidate diff validator requires exactly the four guard
and four trigger changes, preserving policies, ACLs and the reporting predicate.

The first local runner attempt referenced a nonexistent generic wrapper; the
standard node test subprocess then met sandbox EPERM. Running the same node:test
file directly succeeded (47/47). Neither setup issue is a product defect.

The later activation harness initially caught an incorrectly copied baseline
fingerprint before any database operation. The verifier constant was corrected
to the existing approved manifest; the SQL candidate was not changed. Local
syntax checks also caught two quotation errors in the new aftercheck tool before
execution. These are test-tool preparation issues, not additional product defects.

## Activated Aftercheck

Activation completed at 2026-09-29T19:54:19.734Z; the HTTP aftercheck completed at
2026-09-29T19:55:39.652Z. The prepared manifest above is retained as historical
candidate evidence; the activation receipt supersedes its not-yet-activated status.

The aftercheck used actual Supabase Auth JWTs and PostgREST requests. Separate
ordinary members owned the parent content and its comments/answers. Both block
directions were tested against both authors. New writes and reaction-only PATCH
were rejected for pending/deleted content, private posts, deleted parents and
expired stories, while removing the actor's own reaction remained possible.
Public positive controls and the post owner's approved private-post reaction
passed. The app's actual post-reaction function successfully liked/unliked a
public post and rejected an unavailable private target.

All three Auth users, sessions, profile/content rows, reactions and fixture legal
consents were removed. Independent before/after snapshots match exactly:
`e6a52239a7c8c7c4346add8253a63ab41a7c50237dab98e967c80891dc9c5e79`.
Existing data, schema, grants, flags, MFA and migration history were unchanged by
the aftercheck. No AI fixture, admin account, storage object or production data
was created or modified. This is server/client-function evidence, not native UI
or concurrent reaction acceptance.

## Remaining Boundary

012 is activated and aftertested. AI reaction target/parent visibility and
reaction concurrency are still open, as are the
specific comment/answer read cases above. Other A06 read paths, workers and later
milestones remain governed solely by PLAN.md. Earlier delivered reaction-value,
identity, RSVP, reporting and media evidence is not reopened.

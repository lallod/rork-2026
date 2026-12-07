# A06: AI reaction parent visibility

## Status

**Activated in staging and passed 178/178 actual Auth/HTTP afterchecks.** Staging
has 186 active / 186 local migrations. The owner's "Neste" approved only the
previously specified 202609290013 package. There is no pending activation or
aftercheck for this package.
Production, the existing administrator/MFA, global settings, flags and schedules
remain unchanged. This is A06/H03 evidence in PLAN.md, not another work plan.

## Reproduced Defects

Two existing reaction RPCs had incomplete parent checks:

- AI-generated post comments validated only their own availability/AI author.
  Reactions were accepted when the parent post was hidden, paused, attached to a
  paused AI author, missing, the wrong activity type or the comment itself.
- Reactions to real member comments on AI posts validated the post's status and
  visibility but did not reject a paused AI author of that post.

The baseline reproduced 21 overlapping new/replace/remove cases across these
two boundaries. They are not 21 independent bugs. The 110 baseline checks validate
the diagnostic execution, positive controls and cleanup, not passing security.
The unavailable-target calls could also return reaction counts through the same
mutation RPC. Normal standalone post/story availability checks already rejected
hidden/paused content and paused authors and were not rewritten.

## Candidate

`supabase/migrations/202609290013_ai_reaction_parent_guards.sql`

SHA-256: `f637d47648fe258146b22d01f968654733d493160f72a05be7cce5bc98ed961b`.

Only two clauses in two existing function bodies change:

1. `set_beta_synthetic_activity_interaction` requires an available parent of type
   `post` when the target is a `post_comment`.
2. `set_beta_synthetic_post_comment_reaction` checks the parent with the existing
   AI activity visibility predicate, which includes the AI author's availability.

No global helper, read policy, grant, table, value list, counter calculation or
capacity trigger is changed. Top-level post/story actions retain their behavior.
Reporting and ordinary reaction functions remain untouched.

The existing AI RPC contract rejects unavailable targets for both adding and
removing reactions. The candidate makes the parent boundary consistent with that
contract: unavailable targets return 22023 without mutating reactions or returning
counts. It does not introduce a separate removal API for unavailable AI content.
Normal unlike still works while content is available. This differs from direct
ordinary-reaction deletion, which remains available after a target is hidden.

## Evidence

| Evidence | Result | Boundary |
| --- | --- | --- |
| [Baseline](verification/a06-ai-reaction-targets-2026-09-29/baseline/results.json) | 110 diagnostic checks; 21 reproduced cases | Run ac7c8415-7985-4537-a58a-8985d98b5bd7 |
| [Candidate](verification/a06-ai-reaction-targets-2026-09-29/candidate/results.json) | 165/165; zero reproduced cases | Run 5f0412be-26a2-45a4-9019-3d8d3a9f3779 |
| [Local checks](verification/a06-ai-reaction-targets-2026-09-29/local-tests.tap) | 26/26 | Actual RPC SQL and existing AI visibility helper in PGlite |
| [Exact package](verification/a06-ai-reaction-targets-2026-09-29/candidate-package.json) | Historical pre-activation manifest | Baseline, candidate, SQL and rollback fingerprints |
| [Sources](verification/a06-ai-reaction-targets-2026-09-29/source-manifest.json) | Pinned | Candidate, staging probe and local tests |
| [Activation](verification/a06-ai-reaction-targets-2026-09-29/activation/receipt.json) | APPLIED_AND_READ_BACK | Atomic, exact tested candidate; 186 migrations |
| [Auth/HTTP](verification/a06-ai-reaction-targets-2026-09-29/http/results.json) | 178/178 PASS | Real JWT, both RPC paths and actual app AI reaction function |
| [Activation guards](verification/a06-ai-reaction-targets-2026-09-29/activation-tests.tap) | 6/6 | Exact package, precommit rollback, uncertain commit and state guards |
| [HTTP guards](verification/a06-ai-reaction-targets-2026-09-29/http-tests.tap) | 4/4 | Scoped targets, credentials, origins and verified cleanup |
| [Shared HTTP guards](verification/a06-ai-reaction-targets-2026-09-29/shared-http-tests.tap) | 7/7 | Ordinary fixture Auth and app source wrapper |
| [Delivery sources](verification/a06-ai-reaction-targets-2026-09-29/delivery-sources.json) | Pinned | Activation/aftercheck tools and safety checks |

Staging probes used real PostgreSQL authenticated role/claims, not actual Auth
tokens/HTTP. Two transaction-local ordinary members, two copied AI fixtures and
their content were rolled back. Independent before/after fingerprints match and
fixture residue is zero. Global settings were never changed in staging.

Coverage includes both reaction paths, new/replacement/removal calls, parent and
child visibility/status, separate parent/child AI authors, malformed parent links,
real comment moderation, author profile privacy and both block directions. Local
checks additionally exercise absent parent authors, absent parent rows, disabled
activity settings and unauthenticated callers with simplified real-profile
predicates. Those local-only cases are not claimed as Auth/HTTP acceptance.

The candidate validator permits only the two exact visibility clauses, including
their repeated snapshot representations. Data, ACLs, global settings, other
functions and the migration ledger must remain unchanged. All writes, including
the candidate itself, were rolled back in the earlier candidate run.

## Activation And Aftercheck

Activation run `effde4d1-0605-454b-9b55-1e456990a88b` completed at
2026-09-29T20:16:16.673Z. The exact baseline and source fingerprints were checked
under locks, both function changes and the ledger entry committed together, and
a separate connection confirmed the exact tested candidate and unchanged data.
No activation retry or SQL alteration was needed.

HTTP run `f7677028-0c09-452f-8aec-a1720745ef0f` passed all 178 checks. Both AI and
real-member comments were tested against unavailable parents, unavailable AI
authors, malformed parent links, moderation, profile privacy and both block
directions. New, repeated/replacement and removal calls reject unavailable
targets without returning counts or altering stored reactions. Available likes
and unlikes, top-level posts/stories and the app's actual AI reaction function
continue to work. The real-comment RPC is boolean-only; its repeated-like case
does not imply support for selecting another reaction value.

Two ordinary Auth users, two AI fixtures and all associated test content were
deleted. Independent readback matched the entire before-test fingerprint;
residue queries found zero fixture accounts, sessions, content or reactions.
No Storage object was created. Production, existing admin/MFA, flags and
schedules were unchanged. This is not native UI or lifecycle acceptance.

A local subprocess restriction initially prevented saving test transcripts via
a child-process wrapper. Direct test execution and transcript capture passed;
this was an evidence-capture issue, not a product or remote test failure.

## Remaining Boundary

Reaction concurrency and separate read projections remain open in A06. The known
ordinary comment/answer read defects are unchanged. This package and prior
012/011/010/009 deliveries need no activation or aftercheck rerun without a
relevant change. Existing work is not rescanned.

# A06: Comment And Answer Read Boundaries

## Status

**Activated in staging and afterchecked: 145/145 actual Auth/HTTP controls.**
The owner's "Neste" approved only the previously specified 014 package. Its
unchanged two-policy SQL was activated atomically and read back independently.
Staging has 187 active / 187 local migrations. Production, existing
administrator/MFA, feature flags and schedules are unchanged. The earlier
139/139 rollback-only controls and 33/33 local entries remain historical
evidence within their stated limits. This report supports the existing PLAN.md;
there is no remaining activation or HTTP aftercheck for this package.

## Reproduced Defects

With separate parent author, child author and unrelated reader, the baseline
exposed nine overlapping cases across two missing read boundaries:

- Comments remained readable beneath deleted, pending or private posts and
  across both block directions involving the post author: five cases.
- Answers remained readable across both block directions involving either the
  question author or answer author: four cases.

The 102 baseline controls are diagnostic/positive-control evidence, not 102
passing privacy assertions. Only the two named child-table boundaries are in
scope; the earlier reaction-write and concurrency deliveries stay delivered.

## Exact Candidate

`supabase/migrations/202609290014_child_content_read_guards.sql`

SHA-256: `ebc3147be8c1161343e764e7fd8989fdff2805578fd3a55c175b0c1ed9e1185e`.

Two restrictive SELECT policies are added for existing anon/authenticated roles:

1. `comments_parent_read_guard` requires a readable, approved, nondeleted parent
   post. Existing post RLS supplies its audience and author/block boundary.
2. `answers_block_read_guard` rejects blocks involving the answer author or
   question author and requires a readable, approved, nondeleted question.

Both retain child-owner and existing admin exemptions. Existing permissive
policies still govern moderation, profile availability and parent access; these
guards cannot create a read grant. No write policy, helper/RPC, trigger, grant,
table, reporting rule or existing data row is changed. Child-owner RLS access
is retained even after a parent is hidden. Actual HTTP testing confirms pending
text can still be edited and published content can still be soft-deleted by its
author. Existing moderation continues to refuse edits to published text. The
post owner can still read eligible comments on their private post.

Ordinary app reads and counts use `post_comments` and `answers` directly, so
these RLS policies apply to those paths. The source app read functions and
parent-ID count projections were exercised through actual Auth/PostgREST.
Account binding and author/answer presentation mapping use isolated fixtures;
this does not claim full author lookup, visual rendering or native acceptance.
Separate AI projections remain in the existing A06 remainder.

## Verification

| Evidence | Result | Boundary |
| --- | --- | --- |
| [Baseline](verification/a06-child-content-read-2026-09-29/baseline/results.json) | 102 diagnostic controls, nine exposures | Run 41796d36-7cbe-474d-b155-b4c37ca0a117 |
| [Candidate](verification/a06-child-content-read-2026-09-29/candidate/results.json) | 139/139, zero mismatches | Run 40f7a4d0-8870-4f95-a776-470b19d4bfb0 |
| [Local tests](verification/a06-child-content-read-2026-09-29/local-tests.tap) | 33/33 | Actual policy SQL and captured existing policies in PGlite |
| [Package](verification/a06-child-content-read-2026-09-29/candidate-package.json) | PREPARED_NOT_ACTIVATED | SQL, baseline, candidate and rollback fingerprints |
| [Sources](verification/a06-child-content-read-2026-09-29/source-manifest.json) | Pinned | Migration, probe and local tests |
| [Activation receipt](verification/a06-child-content-read-2026-09-29/activation/receipt.json) | APPLIED_AND_READ_BACK | Run 1097f161-60ad-4b83-979c-6f6f65ee153b; exact candidate, two policies only |
| [Actual Auth/HTTP](verification/a06-child-content-read-2026-09-29/http/results.json) | 145/145 | Run fe4689c6-695a-4572-8343-8c5a71b27e2b; three ordinary users, all cleaned |
| [Activation safety](verification/a06-child-content-read-2026-09-29/activation-safety.tap) | 6/6 | Baseline/package guards, atomicity, rollback and uncertain-commit refusal |
| [HTTP safety](verification/a06-child-content-read-2026-09-29/http-safety.tap) | 4/4 | Fixture-bound requests, source app reads, no content service-role access |
| [Shared HTTP safety](verification/a06-child-content-read-2026-09-29/shared-http-safety.tap) | 7/7 | Auth identities, cleanup and staging-only invocation |
| [Delivered sources](verification/a06-child-content-read-2026-09-29/delivery-source-manifest.json) | Pinned | Activation, aftercheck and actual app query sources |

The earlier rollback staging probe uses ordinary database roles/claims, not Auth JWT or HTTP. Three
transaction-local member fixtures have distinct parent/child/viewer identities.
Public reads, own reads, parent/child moderation and deletion, inactive profiles,
private posts, anonymous questions, both block directions, own edit/soft-delete
and private-post-owner reads are exercised. Candidate SQL and all test data were
rolled back. Separate connections confirm identical existing-state fingerprints
and zero account/profile/content residue in every run.

Local tests use simplified profile/admin helpers and additionally exercise
orphaned parent rows, service-role bypass and policy-level anonymous behavior.
They do not validate the actual existing administrator's actions or native UI.

## Anonymous Boundary And Test Correction

The [first diagnostic](verification/a06-child-content-read-2026-09-29/diagnostic/results.json)
stopped because anonymous calls lack permission to execute existing `is_admin`.
This was an incorrect test assumption, not a newly introduced product defect.
The probe now records that existing 42501 refusal explicitly. Baseline and
candidate each have 16 anonymous permission denials; those are not evidence
that the new predicates were evaluated as anon. No permissions were widened.
The stopped run was rolled back and independently confirmed clean.

## Actual HTTP Aftercheck

The final run independently restores and verifies a visible fixture before each
of 22 negative read scenarios. It covers raw child reads, parent-ID projections
used for counts, actual app query functions, retained child-owner access, both
block directions against both authors, parent/child moderation and deletion,
inactive authors, private posts and anonymous questions. It also verifies
foreign edits cannot change data, published text retains its moderation refusal,
own pending edits and own published soft deletion survive a hidden parent,
private-post-owner reads, and the app's own pending-answer inclusion.

The two anonymous positive-control calls receive the existing 401/403 refusal with code 42501.
They prove denial, not execution of the new anonymous predicates. No anonymous
grant was added. The final run's existing-state fingerprints match exactly;
all three ordinary Auth users, sessions, profiles, content, photo metadata,
reaction rows and legal-consent records are absent after cleanup. No Storage
objects were created. No existing admin authentication or action was tested.

Four stopped diagnostic runs are retained, not counted as final passes:

- [Run 1](verification/a06-child-content-read-2026-09-29/http-diagnostic-1/results.json)
  stopped at 27 controls because fixture suspension lacked internal setup claims.
  Setup now uses transaction-local service claims only for verified disposable
  member status changes; all HTTP acceptance calls still use ordinary JWTs.
- [Run 2](verification/a06-child-content-read-2026-09-29/http-diagnostic-2/results.json)
  stopped at 57 controls because the existing moderation trigger refuses editing
  approved text. The earlier SQL probe used a postgres session with role switching,
  which bypasses that trigger's session-user condition. Its own-edit result was
  RLS evidence only, not proof that approved text is editable through HTTP.
- [Run 3](verification/a06-child-content-read-2026-09-29/http-diagnostic-3/results.json)
  stopped at 59 controls because fixture moderation was attempted after hiding
  the parent. Fixture states are now prepared while their target is available.
- [Run 4](verification/a06-child-content-read-2026-09-29/http-diagnostic-4/results.json)
  failed the private-post-owner positive control at 121 checks. Suspension had
  intentionally removed fixture location and hidden its photo. Restoration now
  includes that metadata, asserts public readiness and verifies a visible raw
  baseline before each negative case. The earlier run's negative results are
  not independently conclusive and are superseded by the final 145/145 run.

Every diagnostic run cleaned its three users and independently confirmed the
original state. These are test-harness corrections, not additional product fixes.
The SQL candidate was not changed after approval or after activation.

## Remaining Boundary

014 activation and its scoped HTTP acceptance are delivered. Do not re-test this
package or delivered reaction, RSVP or identity packages without a relevant
change or reproduced defect. Other named child-data/AI projection, Storage/older
signed link, privileged RPC and worker boundaries remain under A06. M1 is not
complete; physical UI, actual admin actions and native behavior are separate.

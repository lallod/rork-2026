# A06: AI Child Read Projections

## Status

**Activated in staging and afterchecked: 262/262 real Auth/HTTP controls pass.**
The owner's `Neste` directly following the exact single-file approval question
authorized only 202609290015. The unchanged candidate was committed atomically
and independently read back. Staging now has 188 active / 188 local migrations.
The earlier 466/466 rollback controls and 52/52 local entries remain evidence
within their documented limits. Production, existing administrator/MFA, global settings,
feature flags and schedules are unchanged. This is evidence for the existing
PLAN.md, not a new plan or a new general scan.

## Reproduced Boundaries

The diagnostic baseline completed 359 control points and reproduced 65
overlapping exposures across two missing boundaries. Those 359 controls are
not a claim that privacy passed:

1. AI comments, answers and service reviews could still be returned when their
   parent was hidden, paused, attached to an unavailable AI author, missing,
   wrongly typed or self-referential. The same missing check affected the public
   activity projection, engagement projection and the caller's interaction-ID
   list: 63 overlapping exposures across three child types and four query paths.
2. Real-member comment bodies and counts on AI posts did not check the parent
   AI author's availability: two overlapping exposures.

This is not 65 independent product bugs. Previously delivered reaction writes,
ordinary comment/answer RLS, sharing and concurrency remain delivered.

## Exact Candidate

`supabase/migrations/202609290015_ai_child_read_parent_guards.sql`

SHA-256: `e63d7f56a5189f7b1f6606b1d0088af70ba85fe31692a02191e45a4790876399`.

Only five read-function clauses change:

| Function | Added boundary |
| --- | --- |
| `beta_synthetic_public_activities` | Child requires an available parent of its expected type |
| `beta_synthetic_activity_engagement` | Same parent check before exposing engagement |
| `beta_synthetic_user_activity_ids` | Same parent check before returning interaction IDs |
| `beta_synthetic_post_comments` | Existing visibility helper also checks the post's AI author |
| `beta_synthetic_post_comment_counts` | Same post/AI-author check for counts |

Expected parents are post for post_comment, question for answer, and service
for service_review. Top-level post/question/service/story items still need no
parent. Existing signatures, result shapes, disclosure, ordering, limits,
security mode, ownership, privileges, write functions, visibility helper,
policies, triggers, settings and migration ledger are preserved. No helper or
write endpoint is broadened or otherwise changed.

## Verification

| Evidence | Result |
| --- | --- |
| [Activation receipt](verification/a06-ai-child-read-2026-09-29/activation/receipt.json) | Exact five read clauses, one ledger entry; 54eac072-07df-4843-9807-70573b5bb796 |
| [Auth/HTTP aftercheck](verification/a06-ai-child-read-2026-09-29/http/results.json) | 262/262; 264 HTTP requests; e6dc1c4c-7788-4359-90a2-0ea6d3823e0a |
| [Activation safety](verification/a06-ai-child-read-2026-09-29/activation-tests.tap) | 6/6 |
| [HTTP safety](verification/a06-ai-child-read-2026-09-29/http-tests.tap) | 5/5 |
| [Shared HTTP safety](verification/a06-ai-child-read-2026-09-29/shared-http-tests.tap) | 7/7 |
| [Delivery sources](verification/a06-ai-child-read-2026-09-29/delivery-source-manifest.json) | Activation, aftercheck, guards and actual app-read sources pinned |
| [Baseline](verification/a06-ai-child-read-2026-09-29/baseline/results.json) | 359 diagnostic controls; 65 exposures; cfaa030b-5123-4792-975c-37ede8ff405e |
| [Candidate](verification/a06-ai-child-read-2026-09-29/candidate/results.json) | 466/466; zero mismatches; 7b0f3b92-a6ae-4b47-9fc2-a37f66959cb1 |
| [Local tests](verification/a06-ai-child-read-2026-09-29/local-tests.tap) | 52/52; PGlite executes actual candidate functions and existing visibility helper |
| [Package](verification/a06-ai-child-read-2026-09-29/candidate-package.json) | Exact SQL, baseline, candidate and rollback hashes |
| [Sources](verification/a06-ai-child-read-2026-09-29/source-manifest.json) | Migration, rollback probe and local tests pinned |
| [Rollback reference](verification/a06-ai-child-read-2026-09-29/rollback-reference.sql) | Reference only; not executed as a permanent change |

The earlier rollback probe uses the actual authenticated PostgreSQL role/claims with two disposable
ordinary identities, separate parent/child AI profiles, seven AI activities,
three interactions and one member comment. Every negative variant has a visible
positive control first and is isolated with a savepoint. Bodies, parent-filtered
queries, engagement and interaction-ID projections are tested. Member comment
reads/counts also retain both directions of ordinary-member blocking. Public
top-level reads still work.

Both runs roll back all fixtures. Candidate SQL also rolls back. Independent
connections confirm identical before/after state fingerprints and zero fixture
residue. Candidate acceptance reverses only the five exact clauses in captured
definitions and demands full equality for every other observed field, including
grants, writes, data, settings and ledger.

Local tests additionally cover absent parent/AI-author rows, anonymous claims,
disabled activity settings, moderation/deletion of member comments and a bounded
result limit. These settings are changed only in local PGlite, not in staging.
Local profile-visibility helpers are simplified. The first local assembly check
caught missing SQL statement separators; these were corrected before the
candidate staging run. It was not a product defect or remote activation.

## Activation And HTTP Aftercheck

Activation accepted only the pinned SQL, exact baseline/candidate fingerprints,
source manifest and rollback-reference hash. A locked preflight, transaction and
single migration-ledger insert preceded commit; a separate connection verified
the resulting functions, unchanged privileges and existing data. The historical
candidate-package status remains PREPARED_NOT_ACTIVATED as preparation evidence;
the activation receipt supersedes it. No rollback-reference SQL was executed.

The aftercheck created and signed in two disposable ordinary members through
Auth. It used their actual JWTs through PostgREST, never a service token for
content reads. Two isolated AI profiles, seven AI activities, three reactions
and one real-member comment provided independent parent/child authors.

- Three child types each passed nine negative variants with fresh positive
  controls first: hidden/paused parent, paused parent author, hidden/paused
  child, paused child author, missing/wrong-type/self parent. Actual app source
  tested both public lookup forms, engagement and the caller's interaction IDs.
- A second member could not read another member's interaction IDs.
- Member-comment bodies and counts passed parent-hidden, parent-author-paused,
  wrong-parent-type and both member-block directions. The actual app count
  enrichment helper also retained its existing seeded count without adding
  unavailable member comments.
- Public top-level post/question/service/story reads still worked. All five
  read RPCs denied anonymous calls with the expected permission error.
- Both ordinary accounts, sessions, AI fixtures, reactions, comments, photo
  metadata and legal-consent fixtures were removed. No Storage object was made.
  Independent full-state fingerprints before and after the fixture run matched:
  `49ae945d55819f0edc97b735bb8b8dad35f58d921b794de2f286402288350898`.

The first HTTP execution passed; no product or harness failure was encountered
in this activation/aftercheck delivery. No app-source change was needed.

## Limits And Next Boundary

- The initial rollback evidence uses PostgreSQL role/claims, not real Auth.
  The later aftercheck supplies actual Auth JWT/HTTP evidence for the five reads.
  Fixture construction/mutations use a privileged DB connection; they are not
  proof of ordinary-member write permission or native UI behavior.
- Actual app activity/engagement/interaction-ID modules run with a fixture
  account wrapper. The count helper is isolated from social.ts with injected
  client/ID helpers. Member-comment RPCs are tested directly, not the complete
  comments UI or author-hydration flow. No account-lifecycle claim is made.
- Member answer/review projections, personal AI hide/block preferences and other
  still-unproved read boundaries are not closed by this parent-only result.
- Storage/older signed links, privileged RPCs and worker access/schedules remain
  under the existing A06 remainder. Actual admin actions remain C03.
- No new admin was created, no existing admin/MFA was used or changed, and no
  production deployment or store submission occurred. M1 is not complete.

Next: the still-unproved member answer/review projections and personal AI
hide/block boundaries in the existing A06 remainder. Neither 015 nor the
previous 014 package has a remaining activation or aftercheck.

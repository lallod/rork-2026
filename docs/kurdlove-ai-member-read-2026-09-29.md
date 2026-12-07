# A06: Member Answers And Reviews On AI Content

## Status

**334/334 real Auth/HTTP controls pass in staging. No reproduced product defect,
no new migration and no app-source change.** This closes only the four named
member answer/review read projections and their tested privacy/moderation
boundaries. It is evidence for the existing PLAN.md, not a new work plan.

Staging remains at **188 active / 188 local migrations**. Existing administrator,
MFA, production, feature flags, schedules and stored user content were unchanged.

## Scope

The deployed function bodies were checked against the inspected source in
`202608290006_keep_member_ai_responses_visible_to_author.sql` before any fixture
was created:

| Read projection | Verified output |
| --- | --- |
| beta_synthetic_question_answers | Real-member answer bodies on an AI question |
| beta_synthetic_question_answer_counts | Visible member-answer count |
| beta_synthetic_service_reviews | Real-member review bodies and ratings on an AI service |
| beta_synthetic_service_review_stats | Visible review count and average rating |

Two disposable ordinary members signed in through real Auth. Their JWTs were
used through PostgREST. A separate disclosed AI profile, an AI question, an AI
service, one member answer and one five-star member review isolated these reads.
Fixture setup used privileged DB writes, never the existing admin account.

## Verification

Run: `9daf54c8-4515-4204-b649-b697a76fcf97`.

| Evidence | Result |
| --- | --- |
| [HTTP results](verification/a06-ai-member-read-2026-09-29/http/results.json) | 334/334 controls; 336 HTTP requests |
| [Probe safety](verification/a06-ai-member-read-2026-09-29/http-tests.tap) | 6/6 |
| [Shared HTTP safety](verification/a06-ai-member-read-2026-09-29/shared-http-tests.tap) | 7/7 |
| [Source manifest](verification/a06-ai-member-read-2026-09-29/source-manifest.json) | Test sources, inspected SQL and actual app functions pinned |
| [Before snapshot](verification/a06-ai-member-read-2026-09-29/http/before.json) | Existing data, active schema/ledger and the four function definitions/ACLs |
| [After snapshot](verification/a06-ai-member-read-2026-09-29/http/after.json) | Separate-connection unchanged-state verification |

For each response type, ten scenarios started with positive controls for both
the author and another member:

- Hidden parent, paused parent, paused AI parent author and wrong parent type:
  neither member received the response body or its count/rating.
- Private response author and both directions of ordinary-member blocking:
  the other member received neither body nor aggregate; the author retained
  access to their own approved response.
- Pending response, rejected response and soft-deleted response:
  neither member received it through these approved-content projections.
- All four RPCs denied anonymous requests. Direct reads of the underlying two
  tables were denied for the author, another member and an anonymous caller.

Each scenario checked raw response content, the actual app row parser, aggregate
RPC output and the actual app aggregate mapper. A seeded count of two remained
two when the member response was unavailable, and became three when available.
For services, two seeded four-star ratings plus the visible five-star member
review produced the expected rounded 4.3 rating; hidden member data did not
change the seeded rating. These checks overlap and are not 334 separate bugs
or a percentage of whole-app completion.

The actual functions were extracted without rewriting their bodies from
`questions.ts` and `services.ts`. Their dependencies used the real Supabase
client and the actual synthetic activity/engagement modules. No mocked result
was substituted in the staging checks.

## Cleanup

Both ordinary accounts, sessions, profile metadata, legal-consent fixtures,
AI profile/activities, member answer and member review were removed. No Storage
object was uploaded. Explicit residue checks returned zero for all fixture
categories.

Before and after fingerprints are identical:
`5381e3ca7fcb4fa114886e5b4ca1182abbfd0cb0029a62ccf0b59ae6bb2d06c3`.

This snapshot extends the prior active-state capture with both member tables
and all four read definitions/privileges. No permanent schema, data, setting or
migration change was made. The first staging run passed without a diagnostic
failure.

## Limits And Remaining Boundary

- This verifies read contracts, parsers and aggregate enrichment, not complete
  screen rendering, avatar/author hydration or device behavior.
- Fixture writes do not prove ordinary-member create/edit/delete permissions.
  Previously delivered write checks are not reopened by this read-only result.
- Personal AI activity hiding and AI profile hide/block preferences are the
  next named A06 boundary. They are distinct from ordinary-member blocks tested
  here and are not declared complete.
- Storage/older signed links, privileged RPCs and worker access/schedules remain
  in the existing A06 remainder. Actual admin actions remain C03.
- M1 is not complete; physical acceptance and other plan entries remain open.

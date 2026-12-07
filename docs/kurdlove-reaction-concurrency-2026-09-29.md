# A06: Reaction Concurrency

## Status

**253/253 staging controls passed, including 48 controlled overlaps across eight
targets, real Auth/HTTP and actual app API checks. Local probe guards: 8/8.** No
product defect was reproduced and no product fix or migration was needed.
All three ordinary test accounts, two AI fixtures and their content were removed;
independent readback confirms unchanged existing state. This document is evidence
for the existing A06 task, not a new plan. Production/admin/MFA were untouched.

## Coverage

Eight targets use six existing reaction tables: ordinary posts, comments,
stories and answers; AI posts, stories and comments; real comments on AI posts.
For each target, two independent PostgreSQL connections execute with the actual
authenticated member role and fixture user claims. This is distinct from the
subsequent real Auth/JWT/PostgREST checks.

Six controlled scenarios per target:

1. Same-user duplicate insert while the first transaction is uncommitted.
2. Same-user duplicate insert after the first transaction rolls back.
3. Same-user replacement, or repeated like for like-only controls.
4. Removing an existing reaction while a replacement/repeat is in flight.
5. Two different users reacting before the first transaction commits.
6. Removing while an initial, still-uncommitted insert is in flight.

The probe records actual `pg_blocking_pids` evidence when row/unique-key locking
is expected. It confirms completion or blocking before the first commit for
operations that do not require contention. Final rows, actor identity and
reaction values are checked after commit. A settled explicit unlike follows
every scenario and must leave zero fixture reactions.

Real HTTP checks send duplicate likes and a second user's like concurrently,
then repeat/replace and remove. Actual app post and AI reaction functions are
also exercised; AI engagement is re-read to verify count, per-reaction breakdown
and the requesting user's own state. The fixture account wrapper replaces only
account context, not the API functions or network calls.

## Interpretation

An in-flight response is not a promise about all future commits. Two different
users may each receive count 1 while their transactions overlap; settled reads
must return count 2. Likewise, a delete cannot see another transaction's new,
uncommitted row: overlapping add/remove may linearize remove-before-add. A later
explicit removal must succeed. These are not classified as lost updates.

The boolean real-comment RPC uses `ON CONFLICT DO NOTHING`. Repeating an already
committed like is a no-op, not a row-locking replacement. Other upsert paths do
update and must demonstrate contention in the applicable scenarios.

No claim is made about cross-device last-tap ordering, native gestures, animation
timing or screen lifecycle. Existing UI and physical-test boundaries remain in
their original tasks; completed access/visibility tests are not rerun here.

## Test Corrections

- [First diagnostic](verification/a06-reaction-concurrency-2026-09-29/diagnostic-1/results.json):
  the test attempted `love` on an ordinary like-only comment. Existing validation
  correctly rejected it; the contention assertion obscured the returned error.
  The probe now respects existing reaction choices and reports early errors.
- [Second diagnostic](verification/a06-reaction-concurrency-2026-09-29/diagnostic-2/results.json):
  the test expected row locking for the real-comment RPC's no-op repeat. The
  expectation now distinguishes no-op behavior from updating upserts.

Both diagnostic runs removed all three temporary ordinary accounts and test
content. Their independent before/after fingerprints match. Neither is reported
as a product failure or included in a summed passing-test total.

## Evidence

- [Final result](verification/a06-reaction-concurrency-2026-09-29/final/results.json):
  run `e35ced5e-1989-4c93-9aba-8a7319ca7761`, 253/253 checks and 48 controlled races.
- [Before](verification/a06-reaction-concurrency-2026-09-29/final/before.json) and
  [after](verification/a06-reaction-concurrency-2026-09-29/final/after.json): identical
  full-state fingerprints, all cleanup residue checks zero.
- [Local probe guards](verification/a06-reaction-concurrency-2026-09-29/local-tests.tap).
- [Source fingerprints](verification/a06-reaction-concurrency-2026-09-29/source-manifest.json).

Staging remains on the exact active 013 candidate, with 186 migrations. Test
accounts use unique run-bound identities, never administrator roles. Cleanup
requires matching identity, purpose and run metadata before account deletion.
Independent readback compares the existing schema/data/grants/settings/MFA and
migration ledger. No actual Storage file is created.

## Remaining Boundary

This scoped reaction-concurrency boundary is delivered. The next A06 remainder
is the already-reproduced ordinary comment/answer read boundary, then the other
explicitly named read/Storage/privileged-RPC and worker remainders in PLAN.md.
Do not rerun delivered reaction, RSVP or identity packages without a relevant
change. M1 and physical-mobile acceptance are not claimed complete.

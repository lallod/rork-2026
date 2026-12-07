# A06: last RSVP place

## Status

**Activated in staging and passed 64/64 concurrency and actual Auth/HTTP
afterchecks.** The owner's "Neste", directly following the exact single-file
approval question, authorized only 202609290011. Staging and local source both
have 184 migrations. Ordinary-event evidence and the earlier 29 local/23
rolled-back candidate checks are preserved below. This is evidence under the
sole PLAN.md, not a new work queue.

Production, the existing administrator/MFA, feature flags and schedules were
untouched. Earlier event UI, transport and identity-lock work is not reopened.

## Ordinary Events

[Baseline results](verification/a06-rsvp-capacity-2026-09-29/baseline/results.json),
run 0b25b3f8-e513-46c2-ad0f-57490a2c37c9, completed
2026-09-29T18:04:48.260Z. The diagnostic run has 35 supporting checks overall;
this is not a claim that AI capacity passed.

The fixture event has capacity two with one already occupied seat. Two separate
PostgreSQL sessions use authenticated member roles and claims. The observer
checks actual blocking PID relationships before releasing the first transaction.

- First contender commits: second contender waits, then receives P0001; exactly
  two seats, including the pre-existing fixture attendee, remain occupied.
- First contender rolls back: the waiting contender takes the released seat.
- Same member retries concurrently: the retry waits, then succeeds without an
  extra attendee row. Each final state is confirmed through the HTTP summary RPC.
- Actual Auth JWT/PostgREST checks cover repeat upsert, full-event rejection,
  interested-to-going promotion, cancellation and taking a freed seat.
- Forged participant identity, anonymous join and deleting someone else's RSVP
  do not change their attendance.

No ordinary-event code or migration was changed. These controlled races use
direct PostgreSQL sessions, not two simultaneously scheduled native app taps.

## Reproduced AI Defect

AI event presentation adds payload.attendees to the real RSVP count and displays
payload.maxAttendees. The existing interaction RPC checked target visibility and
actor identity but did not enforce this advertised capacity.

With four disclosed seed attendees and maximum five, two ordinary accounts both
received successful actual Auth/HTTP RSVP responses. The engagement RPC returned
two real RSVPs, giving **six attendees for five places**. This is a reproduced
sequential overbooking defect; simultaneous requests are not needed to expose it.

All three ordinary Auth fixtures, their sessions/profile/event/RSVP data, the AI
actor/event and notification rows were removed. Independent captured-state
readback equals the starting state:
cf8f0b2de3c4895ecc39cdcd90f4e13ee605e850e217fd8adaee64f1bba0cc7a.

## Candidate

[202609290011](../supabase/migrations/202609290011_synthetic_event_rsvp_capacity.sql)
adds one private trigger function and one before-insert/update trigger on AI
activity interactions. Existing RPC definitions, grants and ordinary-event
guards are unchanged. It:

- Serializes RSVP writes using an event-scoped transaction advisory lock.
- Counts disclosed seed attendance plus other real RSVPs against the limit.
- Excludes the current member from occupancy so an own retry does not double
  count. Cancellation remains the existing delete path, including when capacity
  metadata becomes malformed. Other interaction types return unchanged.
- Preserves the client's missing/null/zero unlimited-capacity convention.
- Rejects malformed explicit counts instead of silently ignoring the limit:
  values must be non-negative JSON numbers, integral and within JS safe range.
- Grants no direct function execution to PUBLIC, anon, authenticated or
  service_role, including in the presence of permissive default privileges.

SHA-256: 8c17ee2adf4a1ab0dcba6a90edc2d2e4a3a8022ac76465290202b3c186240aaa.
[Exact package](verification/a06-rsvp-capacity-2026-09-29/candidate-package.json),
[source manifest](verification/a06-rsvp-capacity-2026-09-29/source-manifest.json),
[rollback reference](verification/a06-rsvp-capacity-2026-09-29/rollback-reference.sql).
The rollback reference is not executed and would restore the overbooking defect.
There is no data rewrite, removal of existing RSVPs, UI change or publication.

## Candidate Verification

- [Local results](verification/a06-rsvp-capacity-2026-09-29/local-results.tap):
  **29/29 entries**, comprising 25 nested SQL cases and four parent/tool entries.
  The actual existing RPC and new trigger run in isolated PostgreSQL/PGlite.
  Seeded capacity, retries, cancellation, unlimited defaults, full/overfull seed
  counts, malformed values, direct update into RSVP, visibility/type boundaries
  and direct function privileges are covered. These are not concurrency tests.
- [Staging candidate](verification/a06-rsvp-capacity-2026-09-29/candidate/results.json):
  **23/23**, run 0f646537-359f-4e00-9e51-57b0196aceda, completed
  2026-09-29T18:10:11.395Z. Real authenticated roles and the existing RPC in one
  transaction. The first real attendee succeeds, the second is denied at the
  advertised limit, retries stay singular and cancellation frees a seat. Save,
  aggregate count, unlimited defaults and invalid/full seed metadata are tested.
- Removing only the candidate's new function/trigger from its snapshot restores
  the entire baseline. All changes were rolled back; independent readback matches
  the fingerprint above, with zero Auth/profile/AI fixture residues.
- Candidate snapshot fingerprint:
  1adbbadad2225d1c1043061152990d3f7694c7f4e16ed27846d967f00f4b42e7.
- [HTTP fixture guards](verification/a06-rsvp-capacity-2026-09-29/http-safety.tap):
  **6/6**, including staging/TLS, exact fixture identity, no admin access, narrow
  target filters, permitted RPCs and service-credential cleanup restrictions.

## Activation And Afterchecks

- [Activation receipt](verification/a06-rsvp-capacity-2026-09-29/activation/receipt.json):
  run 7b76bf55-2b07-4886-8e23-6079970b88ae, completed
  2026-09-29T19:22:30.809Z. The exact pinned candidate and migration ledger were
  committed atomically and read back on a separate connection. Only one private
  capacity function and its trigger were added; existing tracked data stayed
  unchanged. There are 184 applied migrations, matching local source.
- [Aftercheck results](verification/a06-rsvp-capacity-2026-09-29/http/results.json):
  **64/64**, run b1770573-c62d-473d-9fc0-530fa56bd5a1, completed
  2026-09-29T19:26:25.144Z. Controlled overlapping authenticated PostgreSQL
  transactions proved actual blocking on the new AI RSVP guard. First commit
  denies the second contender; first rollback lets the waiting contender take
  the seat; a concurrent retry by the same member keeps exactly one RSVP.
  Actual Auth/HTTP engagement confirms the final count and each member's state.
- Two real Auth/HTTP join requests dispatched together produce exactly one
  successful RSVP and one capacity rejection. Subsequent retries, cancellation,
  taking a freed seat, nonmember cancellation, anonymous rejection, unlimited
  defaults, seed occupancy and invalid capacity data all behave as expected.
  HTTP dispatch alone does not establish transaction overlap; that is proven
  separately by the controlled database tests and blocking PID readback.
- Three disposable member accounts, their sessions/profiles, AI event/actor and
  interactions were removed. Independent full captured-state readback matches
  before/after exactly:
  d49decc2f263817606ada17aaec9635968cab6052bb8131d467cd3d3cdc65140.
- [Activation safety](verification/a06-rsvp-capacity-2026-09-29/activation-safety.tap)
  **6/6** and [aftercheck safety](verification/a06-rsvp-capacity-2026-09-29/aftercheck-safety.tap)
  **4/4** pass. The unchanged shared HTTP fixture guards were rerun, **6/6**.
  [Delivered source manifest](verification/a06-rsvp-capacity-2026-09-29/delivery-sources.json)
  pins the tools and exact SQL used. The prepared candidate manifest remains
  historical evidence, not an outstanding activation request.

## Remaining Boundary

This exact package has no pending staging activation or concurrency/Auth/HTTP
aftertest. Neither ordinary nor AI last-seat acceptance needs a new general scan.
No production activation is authorized or performed.

This does not certify concurrent administrative edits to capacity/seed metadata,
expired-event behavior, native UI, all content visibility paths or physical tests.
Those are not silently declared delivered by this last-seat test. Other already
named A06 server/content and worker remainders remain in PLAN.md.

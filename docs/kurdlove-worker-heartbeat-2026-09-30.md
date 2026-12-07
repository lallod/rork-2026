# C05: local worker heartbeat and failure reporting

Date: 30 September 2026. Evidence for the existing C05 remainder in
[PLAN.md](../PLAN.md), not a new work plan.

## Reproduced and corrected locally

The new 25-case source-execution suite first produced **12 passes / 13 failures**
against the previous worker code. These are overlapping assertions, not thirteen
independent product defects. The failures demonstrated missing media-worker
heartbeat, false success after account item failure, unreported thrown claim/retry
errors, and silently ignored heartbeat delivery errors.

The two existing worker files now:

- Record started, succeeded or failed with the matching operation key. Media
  reporting begins only after both existing cleanup flags permit processing.
- Record `batch_failed` instead of success whenever any claimed item failed.
  The existing HTTP batch-summary contract remains unchanged.
- Record `claim_failed` on returned claim errors; unexpected processing exceptions
  record `worker_failed` and return a generic HTTP 500 without raw error details.
- Keep heartbeat failures non-blocking, but emit a fixed warning with stage only
  for both returned RPC errors and rejected promises. No private paths, IDs,
  exception details, signed URLs or credentials are included in these warnings.
- Preserve authentication, secret comparison, flags, queue claims, deletion order,
  completion and retry rules. Unauthorized, GET and OPTIONS requests never record
  a heartbeat or create a processing client.

The existing generic heartbeat RPC supports the media operation key already;
no database migration or new service permission is needed by this correction.
No claim is made that a database write failure can still persist a heartbeat:
the safe local warning is the fallback, whose real delivery remains C05/H08.

## Verification

- **25/25** isolated source-execution heartbeat cases after the fix.
- **12/12** existing account/media deletion behavior regressions.
- Existing activation-integrity marker check passes, updated to require
  conditional failure/success instead of the old unconditional success call.
- **6/6** deny-probe safety tests pass. Source comparison is now unit-tested with
  matching inputs and deliberate source drift, without requiring stale deployed
  code to equal the new local candidate.
- Real default source comparison rejects the old downloaded worker snapshot
  before credential access or HTTP calls, as intended until approved deployment.
- The normal `pnpm supabase:deletion-worker-check` now includes both behavior
  suites as well as the existing integrity check.
- Scoped whitespace check passes.

Tests execute the actual TypeScript source transpiled in an isolated VM, with
in-memory Auth/Storage/database mocks and no network access. Deno is unavailable
on this host, so no Deno-specific typecheck or deployed runtime acceptance is
claimed. The actual deployed 15/15 access result remains evidence for version 1,
not a live proof of this new candidate. Earlier A05 deletion proofs remain valid
for unchanged deletion behavior; these twelve local regressions cover the affected
wrapper. Existing unrelated app/backend checks were not restarted.

## Deployment boundary

Only local files changed. No Supabase requests, fixtures, migration, deployment,
worker execution, schedule, flag, retention rule, admin, MFA or production change
occurred in this delivery.

The remaining C05/H03 step is a specifically approved staging deployment of only
`process-account-deletions` and `process-media-deletions`, followed by fresh
source/config verification and deny-only endpoint checks. Approval to deploy
must not be treated as approval to trigger successful deletion, enable schedules
or change cleanup flags. Successful execution needs a separately bounded fixture
plan and approval; scheduling, alarm receipt and restore remain C05/H08.

## Evidence

- [Before: 12 passed / 13 failed](verification/c05-worker-heartbeat-2026-09-30/before.tap)
- [After: integrity, 12 regressions and 25 heartbeat cases](verification/c05-worker-heartbeat-2026-09-30/worker-checks.txt)
- [Six probe safety cases](verification/c05-worker-heartbeat-2026-09-30/probe-safety.tap)
- [Candidate hashes and source-drift gate](verification/c05-worker-heartbeat-2026-09-30/source-manifest.json)
- [Heartbeat behavior suite](../scripts/worker-heartbeat-behavior-check.cjs)
- [Prior deployed access evidence](kurdlove-worker-access-2026-09-30.md)

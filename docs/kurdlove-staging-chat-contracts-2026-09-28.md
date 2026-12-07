# A06: Activated AI Chat Contracts And Live Staging Evidence

Date: 2026-09-28. Task: A06 in the single locked `PLAN.md`.
Target: existing staging `jajzwkfwuoxkvisvznet`. Production was not changed.
Git base remains `69f658380854e2dad909d1345e044c22c5ed9fb8`; the dirty working tree is not a frozen release candidate.

The owner replied **"Neste"** after the exact two-file staging approval request.
The continuation was explicitly interpreted in the task as approval for those two
files and disposable ordinary-account tests, not production or worker activation.

This delivery supersedes the pending-activation remainder in the earlier
[read-only preflight evidence](kurdlove-staging-preflight-evidence-2026-09-28.md).
Completed app UI, account-lifecycle, language and design work was not restarted.

## Activation

[Activation receipt](verification/a06-chat-contracts-2026-09-28/activation.json):
run `2db9c4e6-6f91-48d3-9bb6-0dc1945c337b`, completed at `2026-09-28T20:11:52.528Z`.

- Only `202609250001_synthetic_message_history_pages.sql` and
  `202609250002_synthetic_message_send_receipts.sql` were applied.
- Both file hashes and the full captured before-state matched the reviewed package.
- Both migrations and their ledger entries were committed in one transaction.
  A five-second lock timeout and 60-second statement timeout bounded the attempt.
- Precommit evidence was saved before commit. Existing definitions/ACLs and the
  rollback reference are retained in `tmp/a06-chat-activation/2db9c4e6-6f91-48d3-9bb6-0dc1945c337b/`.
- A separate database connection verified the committed contracts and valid history
  index. Authenticated access was available; anonymous execution was not.
- Existing policies, table grants/RLS, triggers and dependency functions were unchanged.
  The migration added, changed or removed no message rows.
- [Final migration check](verification/a06-chat-contracts-2026-09-28/migrations-after.json):
  **171/171**, zero pending files. No Edge Function deployment was necessary.

The rollback reference was not executed. This is not a demonstrated general
database restore, production rollout or account-deletion-worker activation.

## Live Contract Tests

[Full results and cleanup](verification/a06-chat-contracts-2026-09-28/results.json):
run `e10bd788-74e3-4b6a-943b-daabc7c20d34`, **59/59 checks pass** on the first live run.

Two freshly created, hidden ordinary member accounts obtained real Auth sessions.
Their API tests used those ordinary JWTs, not the service key. No test admin was created.
The service credential was restricted to creating and deleting the exact fixture identities.
Privileged SQL was used only for fixture setup, observations and cleanup validation.

Covered behavior:

- Anonymous send/history calls denied, with actual PostgREST permission errors.
- Exact sender, recipient, attempt ID, normalized body/type and stable retry receipt.
- Reusing an attempt for different content or a different recipient denied.
  Another sender can independently use the same attempt UUID.
- Missing V2 attempt ID, unavailable source activity and another account's media
  asset ID rejected. The legacy signature still returns a valid receipt.
- A deleted attempt cannot be resurrected. Blocking rejects new sends and retries;
  it does not block the other account. Unblocking restores the original receipt.
- A profile without completed onboarding cannot send or read history.
- Three races use separate PostgreSQL connections and ordinary authenticated
  roles/claims, verified not to be admins. The second query was observed waiting
  on the first transaction with `pg_blocking_pids`, not merely launched nearby in time.
- Matching concurrent attempts produce one row and one receipt. Conflicting content
  is rejected after the first commit. If the first transaction rolls back, the waiting
  attempt becomes the sole committed message with its own valid receipt.
- 605 setup rows share the same timestamp. Including real test sends, **610 own rows**
  are returned in four pages, in exact database order, with no omissions or duplicates.
- Exact lookup finds the oldest row beyond the former 500-row boundary. The other
  account cannot resolve that ID and sees only its own two messages.
- Deleted rows are excluded; page size is bounded; partial, conflicting and infinite
  cursors are rejected; an unavailable recipient is denied.
- Direct authenticated table reads/inserts/updates/deletes are denied. Denied writes
  leave the original content unchanged.

The race tests exercise real database concurrency but use explicit ordinary-role
claim simulation. JWT validation is separately exercised by the HTTP tests.
The 605 history rows are setup fixtures, not 605 UI sends. The foreign media test
uses one metadata-only asset; it does not prove Storage signing or image rendering.

## Cleanup And Local Controls

Both fixture accounts were revalidated by exact email, run nonce, purpose, ID and
non-admin role before deletion. An independent database connection confirmed zero
remaining auth users, profiles, sessions, AI messages/interactions and media assets
for both fixture IDs. No Storage objects were created. Both pre-existing AI targets
retained their original database fingerprints.

- Activation safeguards: **7/7** local tests pass.
- Live probe safeguards: **7/7** local tests pass.
- Existing preparation/read-only safeguards: **22/22** pass.
- Tests cover production refusal, fixed hashes, atomic failure handling, baseline
  drift, evidence-write failure, uncertain commit acknowledgement, scoped credentials
  and exact fixture cleanup. No automatic retry follows an uncertain commit.

## Remaining Boundaries

A06 remains **DELLEVERT**. The chat activation, receipt, history, account separation,
blocking and tested races above are delivered and must not be repeated without a
relevant change or reproduced defect.

Still open in the existing A06 criteria: private-media signing and raw media/alias
contracts, reports/evidence, reaction values, locked identity fields, the last RSVP
slot, server permissions and approved/rejected content where no live proof exists.
Scheduled worker execution/credentials remain A06/C05 and retention decisions H01.
Browser/native UI and physical-device behavior were not tested in this backend pass.
No commit, push, production publication, new admin or schedule change was performed.

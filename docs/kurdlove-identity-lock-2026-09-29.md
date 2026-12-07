# A06: persistent member identity locks

## Status

**Activated in staging and passed 86/86 actual Auth/HTTP afterchecks.** The owner's
"Neste", directly following the exact single-file approval question, authorized
only 202609290010. Staging and local source now both have 183 migrations. This is
evidence for the locked-identity remainder in the sole PLAN.md. Production, the
existing administrator/MFA, feature flags and schedules are unchanged.

Existing edit-profile UI and account/draft tests remain delivered under
[the earlier editor evidence](kurdlove-edit-profile-safety-2026-09-13.md).
No new UI sweep or client redesign was performed.

## Reproduced Defect

Direct member edits to name, birthday and gender are already rejected. Birthday
and gender guards, however, depend on old status being active or the old
profile_completed_at being non-null. An ordinary member could first save
status=incomplete and profile_completed_at=null, then change birthday/gender in
a second request. A single combined reset/identity request was already denied.

[Baseline results](verification/a06-identity-lock-2026-09-29/baseline/results.json):
run eeb54463-871f-4f06-b533-a2c18b3bf437, 49 supporting diagnostic checks,
completed 2026-09-29T17:34:51.613Z. The bypass was reproduced for active/completed,
active-without-timestamp and incomplete/previously-completed fixtures. These are
six manifestations of one reset bypass, not six independent new product bugs.
The baseline is not a passing security test.

## Narrow Candidate

[202609290010](../supabase/migrations/202609290010_persistent_member_identity_lock.sql)
adds one trigger and one private trigger function. For ordinary profile updates:

- Preserve the existing completion timestamp once set, including when an editor
  saves an incomplete draft or sends a replacement timestamp.
- If an older active profile has no completion timestamp, retain its identity
  lock by assigning the current transaction timestamp when status/completion is
  next updated. No earlier completion date is invented.
- Keep first onboarding editable while the old profile is incomplete and has no
  completion marker. Existing name, birthday and gender guards are unchanged.
- Permit status to become incomplete and biography edits to save normally.
  Current app sign-in readiness also requires active status and completion score;
  retaining the marker does not by itself make an incomplete profile launch-ready.
- Preserve existing admin/service-role correction access. No new direct function
  execution permission is granted to PUBLIC, anon, authenticated or service_role.

There is no data rewrite, backfill, new identity column, RLS/grant expansion,
change to existing guard definitions, or modification of an existing real user.
SHA-256: 3ba8c8033af76c81882fb00f775aaee37789c9d0b24931dfbcbc9a327e8a732b.
[Exact package](verification/a06-identity-lock-2026-09-29/candidate-package.json),
[source manifest](verification/a06-identity-lock-2026-09-29/source-manifest.json),
[rollback reference](verification/a06-identity-lock-2026-09-29/rollback-reference.sql).

## Verification

- [Local tests](verification/a06-identity-lock-2026-09-29/local-results.tap):
  **26/26 entries**, 22 nested SQL cases plus four parent/tool entries. Actual
  candidate and existing name/birthday/gender SQL in isolated PGlite. Direct and
  two-step edits, first onboarding, repeated saves, preservation of dates, current
  timestamp for older active rows, draft biography/status, trusted correction
  paths and revocation despite explicit default grants. Staging/TLS/rollback,
  pinned SQL, exact scope and independent readback guards are included.
- [Final staging candidate](verification/a06-identity-lock-2026-09-29/candidate/results.json):
  **52/52**, run 212f9f1e-1334-4267-8315-e4f2d1f12165, completed
  2026-09-29T17:39:39.952Z. Real PostgreSQL authenticated role and JWT claims, with
  a disposable ordinary profile. Direct/null edits denied; unchanged identity and
  editable biography accepted; reset/second-write bypass denied; first onboarding
  and first completion remain functional.
- Removing only the newly added function/trigger from the candidate snapshot
  restores the complete captured baseline. Existing tracked data, guard bodies,
  permissions, migration ledger and other schema remain unchanged.
- All four remote runs were rolled back, independently read back and left zero
  temporary Auth/profile rows. The unchanged fingerprint in every run is
  7626551f31029252a011ece1e708ba3236c25170c5845364c2f1a50d952cea6d.
  Final candidate fingerprint:
  3623ea558757689dff9824d4cf4d6177de06b131a28b0805f51fa9ead45dd9df.

## Failed Attempts Kept Visible

1. [First candidate](verification/a06-identity-lock-2026-09-29/attempts/default-grants.json),
   run 483e9343-fcb0-44be-a545-ca7ed0a451eb: the scope check caught staging's
   explicit default execute grants on the new function. The initial SQL revoked
   PUBLIC only. The final SQL explicitly revokes anon/authenticated/service_role
   as well. This attempt rolled back before creating its profile fixture.
2. [Fixture setup](verification/a06-identity-lock-2026-09-29/attempts/fixture-role.json),
   run 1beb32a7-89aa-4e52-aaf5-5e02523a413d: the probe's trusted fixture reset left
   the legacy request.jwt.claim.role set to authenticated. The new guard correctly
   preserved the completed marker, so the reused row was not a fresh onboarding
   fixture. The probe now sets both role-claim formats and asserts auth.role()
   before reset. No SQL/product change was made for this test setup correction.

## Activation And Actual HTTP

- [Activation receipt](verification/a06-identity-lock-2026-09-29/activation/receipt.json):
  run 8f4a9220-c36d-4ba6-9ed0-b151ce67b29b, completed
  2026-09-29T17:49:58.629Z. The exact pinned SQL and migration ledger were committed
  atomically, then read back on a separate connection. Only one new function and
  trigger were added. Existing tracked data, permissions and other definitions
  stayed unchanged. No default execute access was introduced.
- [Actual HTTP results](verification/a06-identity-lock-2026-09-29/http/results.json):
  **86/86**, run ce65cde5-5db3-4cad-bfe5-f48a5e9b96e8, completed
  2026-09-29T17:54:38.149Z. Two disposable ordinary accounts used actual Auth JWTs,
  PostgREST profile writes and the own-private-profile RPC. Active/completed,
  legacy-active/null and incomplete/previously-completed states were exercised.
  Direct/null identity changes, combined and two-step resets, repeated completion
  timestamp changes and upsert replacement were rejected or safely preserved.
  Normal biography edits, unchanged identity and first onboarding/completion work.
- Direct profile deletion could not remove the fixture; subsequent replacement
  attempts still could not change identity. Other-user patch/delete/upsert and
  anonymous mutation could not change the fixture. The private reader returned
  exactly the signed-in account. This does not claim the app save wrapper, account
  deletion worker, native UI or physical-device acceptance was exercised here.
- Both Auth accounts, their sessions and profiles were removed. Independent full
  captured-state readback matched before/after exactly:
  33df8af638b43c5980c73b8a70c54e43707513f67c11be87cd053507c0e205e4.
- [Activation safety](verification/a06-identity-lock-2026-09-29/activation-safety.tap)
  **6/6** and [HTTP safety](verification/a06-identity-lock-2026-09-29/http-safety.tap)
  **6/6** cover staging-only targeting, exact package/baseline, rollback before
  commit, uncertain-commit no-retry, fixture-only mutations, service credential
  restrictions and refusal to touch an administrator.
- [Delivered source manifest](verification/a06-identity-lock-2026-09-29/delivery-sources.json)
  pins the activation and HTTP tools. The earlier candidate manifest remains
  historical preparation evidence, not a still-pending activation request.

## Remaining Boundary

This exact package has no pending staging activation or HTTP aftertest. The
existing administrator was not used; trusted correction behavior was tested
locally, not by modifying a live admin or existing member.

The candidate does not reconstruct lost historical completion markers or decide
whether existing incomplete/null rows completed onboarding in the past. No
automatic birthday/gender correction or historical data repair is claimed.
Unrelated RSVP, server/content, worker and physical-device remainders remain in
PLAN.md. Delivered reaction/report/media packages are not reopened.

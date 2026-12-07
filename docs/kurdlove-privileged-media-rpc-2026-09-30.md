# A06: Privileged Media RPC Boundaries

Evidence under the existing locked `PLAN.md`, not another plan.

## Result

**95/95 checks pass for 15 named privileged media RPCs in staging.**
There were 35 real HTTP requests: 30 denied target calls (anonymous and ordinary
member for each RPC), one read-only operator predicate, and four Auth lifecycle
requests. No product defect was reproduced. No SQL, application, deployment,
feature-flag, schedule, administrator/MFA or production change was made.

Staging remains at 191 migrations. This is deny-only evidence: it does not prove
successful administrator actions, worker execution or physical-device behavior.

## Named Functions

| Expected boundary | Functions |
| --- | --- |
| Signed-in administrator guard; ordinary members denied | `admin_media_pipeline_overview`, `admin_media_cleanup_dry_run`, `admin_capture_media_storage_snapshot`, `admin_media_storage_status`, `admin_media_legacy_migration_status`, `admin_media_rollout_status`, `sync_synthetic_profile_photos_from_pool` |
| Server-only execution; both client roles denied by grants | `admin_moderate_profile_photo_media`, `media_asset_reference_count`, `service_claim_media_deletions`, `service_complete_media_deletion`, `service_fail_media_deletion`, `service_commit_profile_photo_legacy_migration`, `cleanup_orphan_media_visibility_dependents`, `cleanup_profile_media_dependents` |

Two previously covered access helpers were omitted rather than reopening the
completed private-photo package. Member upload/resolution and report-recovery
functions are not mislabeled as admin-only functions by this test.

## Verification

- Checked exact anonymous/member/server execution grants and configured search
  paths for all 15 targets.
- Created one ordinary Auth fixture and verified its real `authenticated`,
  `aal1` session and matching Auth user ID. No administrator fixture was created.
- Obtained 29 expected permission denials in a read-only SQL transaction. Each
  role and user identity was checked before invoking the target; malformed
  arguments and read-only-write errors cannot count as permission denials.
- For the session-user-sensitive photo-pool sync, verified the exact read-only
  helper source and the caller's guard-first body, then obtained `false` from
  that predicate through the actual member HTTP session. This is its denial
  preflight; a PostgreSQL operator connection is not an ordinary HTTP session.
- Only after each exact denial preflight, invoked its named target through
  PostgREST with anonymous or member credentials. All 30 calls were rejected:
  anonymous/server-only execution by `42501`, administrator-only member actions
  by the explicit `P0001` authorization guard.
- Compared independently read state after SQL preflight, after HTTP attempts,
  and after cleanup. No existing or fixture data was changed by the RPC attempts.

The 95 checks are 30 grant/search-path assertions, two Auth assertions, one real
operator-predicate assertion, 29 SQL denials, 30 HTTP denials, and three state
comparisons. They are not 95 separate bugs or a global readiness percentage.

## Artifacts

Final run: `b3311478-b2fd-4443-8cff-f1a4c894c58d`.

- [Actual HTTP and state evidence](verification/a06-privileged-media-rpc-2026-09-30/http-results.json)
- [Probe safeguards: 7/7](verification/a06-privileged-media-rpc-2026-09-30/probe-safety.tap)
- [Reused Auth safeguards: 7/7](verification/a06-privileged-media-rpc-2026-09-30/shared-auth-safety.tap)
- [Source manifest](verification/a06-privileged-media-rpc-2026-09-30/source-manifest.json)

Before/after fingerprint:
`599179ff5e56344eb9184ac0310c4f409e75490de03906f55251ff969e43f287`.
The snapshot includes the current approved migration/schema state, the 15
functions and their operator helper, media maintenance tables, existing profiles,
photo-pool data and the inherited admin/MFA/feature-flag checks. Saved evidence
contains fingerprints, grants and result codes, not credentials or user content.

## Probe Corrections

The two diagnostic runs are retained, not relabeled as passing:

1. [Identity diagnostic](verification/a06-privileged-media-rpc-2026-09-30/identity-probe-diagnostic.json):
   the anonymous identity preflight tried the internal `is_admin()` helper and
   correctly lacked execute permission. The target-attempt guard prevented this
   from becoming a false-positive target denial. Identity validation now uses
   the actual database role, Auth user ID and read-only state; ordinary account
   ownership/role is separately verified before use and cleanup.
2. [Session-user diagnostic](verification/a06-privileged-media-rpc-2026-09-30/session-user-probe-diagnostic.json):
   `SET ROLE` did not change the PostgreSQL connection's trusted `session_user`.
   Photo sync therefore reached a write and was stopped by the read-only
   transaction (`25006`). No write committed and no target HTTP call ran. The
   corrected preflight uses the real member HTTP predicate as described above.

One local safeguard initially exposed an unanchored guard-first pattern in the
probe; it was anchored to the first function block before the final remote run.
These were verifier corrections, not three application security defects.

## Cleanup And Remainder

All three runs removed their ordinary test accounts and sessions. Each reported
zero remaining fixture profiles, media assets, profile photos and legal consents.
No Storage objects, content fixtures or administrator accounts were created.
Each run's independent before/after state matched. No successful maintenance RPC
was executed with a service credential; that credential was limited to exact
fixture Auth creation and validated deletion.

This closes the named 15-RPC denial boundary only. The already-delivered signed
link and private-media evidence is retained without rerunning it. The next
existing A06/C05 boundary is deployed worker authorization and schedule/heartbeat
evidence. Successful administrator workflows remain C03. Remaining Storage/server
coverage must be reconciled against existing evidence before closing A06, not
treated as an excuse for a new general scan.

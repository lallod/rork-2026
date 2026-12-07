# A06: private profile photo contracts

Date: 28 September 2026. Target: existing staging `jajzwkfwuoxkvisvznet` only.
This is delivery evidence under the single locked `PLAN.md`, not another plan.

## Result and scope

Two defects were reproduced using new disposable ordinary users and fixture PNGs:

1. The resolver correctly returned the blur variant, but a different user could
   sign and download the legacy original directly from private Storage. Both
   requests returned HTTP 200; the downloaded bytes exactly matched the fixture.
2. The genuine owner could not approve a photo access request. PostgreSQL returned
   `42804`: `status` is `photo_access_request_status`, but the CASE expression was text.

The exact migration is **activated and independently read back in staging** after
the owner's continuation on the explicit single-migration approval request.
The subsequent live HTTP/Storage/RPC run passed **154/154 checks**, including the
two reproduced defects and the approval flow that the baseline could not finish.
The earlier 40/40 rollback-only checks remain historical candidate evidence;
they are not counted as additional post-activation coverage.

Staging now has **172/172 migrations, none pending**. `media_pipeline_v2`,
`photo_blur_enabled`, and `media_cleanup_enabled` were already disabled and remain
disabled. Private states were installed only on disposable test profiles; this
does not claim users can enable the disabled feature. No real private user photo
was read, copied, changed or deleted.

## Live baseline

[HTTP/Storage baseline](verification/a06-private-media-2026-09-28/http-baseline.json):
run `2628242d-e991-486f-b513-fb816d6f6e66`, 20:36 UTC.

- Two actual Auth accounts, ordinary password-sign-in JWTs, 11 fixture PNGs.
- 73 recorded checks: 71 pass, two fail for the same legacy-original bypass.
- Owner avatar/card/full and visible-viewer resolution pass; actual signed image
  bytes are reachable. Signature tampering is rejected. Resolver links have a
  maximum 300-second encoded lifetime and responses are private/no-store.
- Anonymous resolver/RPC access, direct foreign V2 signing, public bucket URLs,
  internal helper invocation, direct grant/privacy writes and foreign variant
  metadata are denied/hidden as appropriate.
- Raw asset IDs do not alias photo IDs; unknown IDs expose nothing; duplicate IDs
  resolve once; unsupported variant names are rejected.
- Private avatar/card/full requests all return blur, including the legacy fixture.
  The owner retains full access. Request identity is server-bound and self-approval
  is refused.
- The run then stops at the real owner's `42804` approval error. HTTP approval,
  revocation, subsequent blocking/moderation cases were **not completed** by this run.

## Exact candidate

[Package manifest](verification/a06-private-media-2026-09-28/candidate-package.json).
Only `supabase/migrations/202609280001_private_profile_photo_access.sql` was activated.
The original package manifest is preserved as the pre-approval historical record.

SHA-256: `8f86cb595fea26d352604a1fa04bb14b551012e624d1f6413c2fa55f6c4f6e4b`.
Before-state fingerprint: `f08833a61333885d48dc8e4fa0ed755b9333ac9ab93f0e226c63ff6761278799`.

- Adds an auth-bound boolean helper and a **restrictive** SELECT policy for profile
  Storage. Existing policies still apply. Other buckets are not opened or changed.
- Legacy originals require the same full-access decision as the resolver, with
  approved/undeleted matching photo/asset ownership. V2 remains resolver-only for
  other users; owner upload/retry access is retained.
- Casts the approval/rejection CASE to the existing enum. Response ownership,
  blocking, single-handling and grant creation logic are otherwise retained.
- No rollout flag, bucket, account, worker, schedule, admin/MFA or production edit.

The [activation before-state](verification/a06-private-media-2026-09-28/activation-before.json)
preserves the original function/policy snapshot. The
[rollback reference](verification/a06-private-media-2026-09-28/activation-rollback-reference.sql)
is a reference, not an executed or automatically authorized rollback.

## Activation and live verification

[Activation receipt](verification/a06-private-media-2026-09-28/activation-receipt.json):
run `eac8284e-f1e4-4ee8-9c9d-371dc5025ae3`, completed 20:51:34 UTC.
The [approved package](verification/a06-private-media-2026-09-28/activation-approved-package.json)
binds the continuation to the exact SQL file, source hash and original baseline.
Source and before-state were checked again under database locks. The SQL and
single migration ledger entry committed together, after all
[precommit invariants](verification/a06-private-media-2026-09-28/activation-precommit.json)
passed. A separate connection then produced the
[after-state](verification/a06-private-media-2026-09-28/activation-after.json).

Only one existing function changed, one boolean helper and one restrictive policy
were added, and one migration was recorded. Existing policy definitions and grants,
media rows/files, buckets and feature flags were unchanged. The after fingerprint is
`c5ccd8664460882bde659468d8b8a685c27c1caf89e149c72750abf78fcd71fe`.
A final [read-only migration check](verification/a06-private-media-2026-09-28/migration-check-after.json)
confirms 172 local, 172 applied and zero pending. Do not activate this package again.

[Post-activation HTTP evidence](verification/a06-private-media-2026-09-28/http-post-activation.json):
run `b2ae0a6b-d7d0-4c31-95e0-81864bdc5e2d`, 20:54:53-20:55:23 UTC,
**154/154 PASS**. Probe source SHA-256:
`70e1d29d6f48d5d3048f903d1efca55fc206180c16d5e871c878aa873cc377b8`.

- Two fresh ordinary Auth accounts and 11 fixture PNGs exercised actual signed
  downloads and RPCs; no test administrator or real user's photo was used.
- Private legacy-original signing and authenticated download are now denied;
  visible-viewer and owner compatibility still pass. Foreign V2 originals remain
  resolver-only even after access approval.
- Owner approval creates the actual grant; replay and self-approval are refused.
  Rejection, expired/revoked grants and match/unmatch produce the expected access.
- Both block directions, blocked approval, hidden profiles and independent
  pending/rejected/deleted legacy photo/asset states deny unauthorized access.
- Authorized variants, signed PNG bytes, tampered signatures, bounded expiry,
  no-store responses, anonymous denial, raw photo/asset ID separation and direct
  helper/grant/privacy access boundaries pass.
- Independent cleanup queries find zero fixture accounts, sessions, profiles,
  assets, photos, variants, privacy rows, requests, grants, matches, blocks or files.
  Existing control/configuration fingerprints remain unchanged throughout the probe.

The activation and probe safety suites pass **19/19** (eight activation and eleven
probe tests). These are local tooling tests, not extra end-user scenarios.

## Candidate verification

[40/40 rollback-only database checks](verification/a06-private-media-2026-09-28/rollback-pass.json):
run `009034b7-0fad-4c9e-9562-7337a66a2edb`, 20:41 UTC.

Fresh Auth/profile/Storage-metadata fixtures and candidate DDL existed only in one
transaction, then were rolled back. No physical files were created in this probe.
Operations used the ordinary database role and exact fixture claims, with an
explicit non-admin identity check. These are RLS tests, not JWT/HTTP tests.

The fixed behavior covers owner/public compatibility, private-original denial,
approval, rejection, replay, grant expiry/revocation, both block directions,
match/unmatch, hidden profiles, pending/rejected/deleted photo and asset records,
and unchanged internal-helper permissions. Anonymous denial accepts either no
visible row or existing permission denial; anonymous grants were not weakened.

Separate after-rollback queries confirm the original fingerprint and zero fixture
accounts/profiles/assets/Storage rows, no candidate helper and no candidate policy.
11/11 local probe/scope/cleanup/role/SQL safety tests also pass.

## Setup corrections and cleanup

The initial HTTP probe's filename validator rejected `v2-original.png` before any
upload. Its overly narrow test-name regex was corrected, and the exact remaining
fixture was revalidated and deleted. This was a probe defect, not an app defect:
[initial result](verification/a06-private-media-2026-09-28/setup-failure.json),
[cleanup recovery](verification/a06-private-media-2026-09-28/setup-cleanup.json).

Two initial transaction-probe attempts needed test-only corrections: composite
RPC rows needed JSON conversion, and anonymous users cannot invoke `is_admin`.
Both were fully rolled back:
[first attempt](verification/a06-private-media-2026-09-28/rollback-setup-1.json),
[second attempt](verification/a06-private-media-2026-09-28/rollback-setup-2.json).

[Independent baseline cleanup](verification/a06-private-media-2026-09-28/cleanup-final.json)
at 20:43 UTC confirms all four HTTP test accounts, their sessions/profiles/assets
and all 11 uploaded files are absent. Existing configuration is unchanged and
the candidate was still absent at that time.

The first activation attempt stopped before commit because the verifier read
PostgreSQL `name[]` policy roles as a string. The catalog query was corrected to
`roles::text[]`; migration SQL was unchanged and a regression test was added.
[Independent rollback readback](verification/a06-private-media-2026-09-28/activation-setup-rollback.json)
at 20:51:07 UTC confirmed the original fingerprint, 171 migrations and no new
helper, policy or ledger entry before the successful activation attempt.
This was a verifier setup issue, not a third application defect.

The subsequent post-activation evidence contains its own cleanup results for both
new accounts and all 11 files; it does not rely on the earlier cleanup report.

## Remaining boundary

H03 approval, activation and the named profile-photo HTTP/Storage rechecks are
delivered for this package. No remaining approval or rerun is needed for it.
Do not repeat this package or the completed chat package/tests without a relevant
change or reproduced defect. Production and disabled feature flags remain untouched.

This pass does not prove report attachments, chat attachments/raw message-media
aliases, reactions, locked identity, last RSVP slot, deployed worker access,
native UI or physical-device behavior. Those retain their existing A06/T entries.
Previously issued signed links are bearer links valid until expiry; new-signing
denial is not immediate revocation of an already-issued URL.

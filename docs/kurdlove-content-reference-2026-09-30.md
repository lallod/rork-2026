# A06: content-file ownership references

Date: 2026-09-30. Evidence under the existing locked PLAN.md, not a new work queue.

## Result

The bounded reference checks reproduced missing owner, bucket and storage-path validation.
Package **202609300003 is now activated in staging and passes 154/154 real Auth/HTTP/Storage afterchecks**. Its earlier 113/113 transaction-only and 4/4 local safety results are retained.
The owner's next "Neste", directly after the exact single-file staging approval question, authorized this activation and aftertest only.
One additional approved-verification metadata disclosure was reproduced. **202609300004 is now activated in staging and passes 65/65 real Auth/HTTP afterchecks**. Its 26/26 rollback proof remains historical evidence. The owner's following "Neste" approved only this exact package and staging aftertest.
Staging has 193 applied migrations; the repository has 193 local migrations. Production, the existing administrator, MFA, flags, workers and schedules were not changed.

## Evidence

- [Initial baseline](verification/a06-content-reference-2026-09-30/baseline.json): 19/76 expected contracts passed. The 57 failing expectations overlap across seven reference positions and five metadata buckets; they are not 57 independent app defects.
- [First candidate diagnostic](verification/a06-content-reference-2026-09-30/candidate-type-diagnostic.json): 33/113 passed. The candidate incorrectly compared the media_bucket enum with text. That candidate defect was corrected before further testing, with no permanent activation.
- [Corrected candidate](verification/a06-content-reference-2026-09-30/rollback-results.json): 113/113 passed. Extra pending/hidden/deleted/cleanup/path cases explain the larger matrix than the initial baseline.
- [Probe safety](verification/a06-content-reference-2026-09-30/probe-safety.tap): 4/4 passed.
- Probe: `scripts/a06-content-reference-rollback-check.cjs`.
- Local safety: `scripts/content-reference-safety-check.cjs`.
- Candidate: `supabase/migrations/202609300003_content_media_reference_guards.sql`.
- Candidate SHA-256: `3b19c164f325cf05715884c4d3f10119b368735848992b6f637b2ceac84008de`.
- [Activation receipt](verification/a06-content-reference-2026-09-30/activation-receipt.json), [before](verification/a06-content-reference-2026-09-30/activation-before.json), [separate readback](verification/a06-content-reference-2026-09-30/activation-after.json): exact source, two functions, eight triggers, ledger version 192; existing data and unrelated schema unchanged.
- [Real afterchecks](verification/a06-content-reference-2026-09-30/http-results.json): 154/154, two ordinary AAL1 accounts and two actual verification PNGs cleaned up.
- [Activation safety](verification/a06-content-reference-2026-09-30/activation-safety.tap): 5/5; [HTTP safety](verification/a06-content-reference-2026-09-30/http-safety.tap): 6/6.
- [Verification metadata diagnostic and candidate proof](verification/a06-content-reference-2026-09-30/verification-metadata-diagnostic.json): 63/65 total expectations passed, including 26/26 candidate rollback checks. The two failed expectations reproduce the same disclosure in both account directions.
- [Metadata-candidate safety](verification/a06-content-reference-2026-09-30/metadata-candidate-safety.tap): 3/3.
- [Metadata activation receipt](verification/a06-content-reference-2026-09-30/metadata-activation-receipt.json), [before](verification/a06-content-reference-2026-09-30/metadata-activation-before.json), [independent readback](verification/a06-content-reference-2026-09-30/metadata-activation-after.json): one restrictive policy and exact ledger entry; existing data and unrelated schema unchanged.
- [Metadata real afterchecks](verification/a06-content-reference-2026-09-30/metadata-http-results.json): 65/65 passed; two ordinary accounts and two real PNGs cleaned up, with zero residue.
- [Metadata activation safety](verification/a06-content-reference-2026-09-30/metadata-activation-safety.tap): 5/5; [metadata HTTP safety](verification/a06-content-reference-2026-09-30/metadata-http-safety.tap): 6/6. Candidate safety was also rerun locally, 3/3.

## Reproduced Boundary

1. Post media, stories and service provider cover/profile references accepted another owner's asset in the tested database context.
2. Event covers, gallery entries and verification records already rejected a directly foreign asset owner. They nevertheless accepted an own-labelled asset whose storage path pointed at another owner, or an asset from the wrong bucket.
3. Content references also accepted rejected assets and external-URL metadata in the tested paths.
4. New metadata for post, story, event, service and verification storage accepted another owner's folder or traversal-shaped paths. Owner ID alone therefore did not establish file ownership.

These are reference-write findings. They do not establish that every bad reference exposed file bytes, and do not invalidate the earlier positive/negative direct-read evidence for legitimate references.

## Candidate Scope

Two private trigger functions and eight triggers add validation without replacing existing RLS, visibility, moderation, identity or deletion guards.

- Metadata must use a nonempty path under its owner's exact folder, without traversal, encoded/query/fragment/backslash or doubled separators. External URLs are rejected for these five upload buckets.
- Seven reference positions must match the content owner and intended bucket: post, story, event cover, provider cover, provider profile, gallery and verification selfie.
- Asset status must be pending or approved, and not soft-deleted. Pending uploads remain usable by their owner.
- Null references remain allowed for existing optional fields and foreign-key cleanup. Unchanged references can still be soft-deleted or hidden; changing a reference does not gain an inactive-row bypass.
- Existing rows are not rewritten. There were no existing media_assets rows in the five scoped buckets in the staging preflight. This is not a production-data compatibility claim.
- App upload modules already use these dedicated buckets. No client design, upload format or account role changes were made.

## Isolation And Limits

Three independent rounds each inserted two ordinary fixture accounts and metadata only, inside a single rolled-back transaction. No physical Storage object was uploaded. A separate read-only connection confirmed the same existing-state fingerprint after every round:

`dbd13b321d312e3890ba6db2a49545330c2518393471cefb17dd64ff7767781e`

Fixture account and asset residue was zero after each rollback. Candidate DDL was also rolled back. No migration ledger entry was added.

Tests use PostgreSQL's authenticated role with exact fixture claims and verify non-admin identity. The connection's session_user remains postgres, so the existing session-user exemption in the separate moderation-status guard is not tested by these results. Only valid initial content statuses were submitted. Some update failures in the baseline may already be blocked by the real HTTP moderation guard; they are not claimed as independent real-JWT exploits.

## Activation And Real Afterchecks

The exact 003 SQL was activated atomically under a staging lock, with a pre-commit comparison and a separate-connection readback. Only the named additions and migration ledger entry were permitted to differ. The first preflight collector stopped before any transaction because it attempted to inspect a PostGIS aggregate as a function; filtering ordinary functions corrected this collector issue. The approved SQL itself did not change.

The 154 real HTTP checks use ordinary AAL1 member sessions, without the PostgreSQL session-user moderation exemption. They cover seven reference positions, foreign-owner and wrong-bucket inserts/updates, rejected/hidden/deleted asset rejection, forged metadata paths and external URLs. Rejected inserts were separately checked for absence; updates had to leave the original asset unchanged.

Verification-file checks cover owner and non-owner signing/download, anonymous requests, the unsigned public endpoint, byte-identical signed PNG retrieval, and verification-request row isolation. Real administrator review, camera capture and device UI are not claimed.

Both HTTP rounds independently cleaned their two ordinary accounts and two PNGs. No fixture profiles, sessions, assets, verification requests or files remained. Both rounds restored this existing-state fingerprint:

`031a0b3e0fc88cd98a08843356446c88989075a4ae0b9ec0c03af0b1d0efece4`

## Additional Verification Metadata Finding

The dedicated metadata-only round did not repeat the completed reference matrix. It varied only disposable verification-asset status between pending and approved, then used both genuine member sessions and anonymous requests.

When approved, the generic public-media SELECT rule exposed the other member's verification asset metadata (HTTP 200, one row). The Storage signing request was still denied. This is a metadata disclosure, **not evidence that the selfie image bytes were accessible**. Pending metadata and verification-request rows remained private; anonymous requests were denied in this environment.

Activated `202609300004_private_verification_media_metadata.sql` adds one restrictive SELECT policy for the verification-media bucket, retaining owner and existing-admin access and leaving other buckets unchanged. It does not modify existing permissive policies, stored data, file permissions, roles or API functions. Successful real administrator access remains a separate C03 check.

SHA-256: `12b092353efa999e65b82857e3f027d39db9459e252ef31212d33adbf4e1b196`.

Its 26/26 transaction-only checks cover owner/peer/anonymous metadata reads in both account directions for pending, approved, rejected and hidden assets; ordinary public-post metadata is retained. The entire candidate transaction was rolled back and independently compared. The diagnostic's historical FAIL is deliberately preserved; the later activation and real aftertest supersede it, rather than rewriting the baseline.

The 004 activation used the exact approved SHA above, an atomic transaction, a pre-commit drift comparison and independent readback. The separate metadata-only aftertest did not repeat the completed 154 reference checks or apply candidate SQL. Genuine owner, peer and anonymous requests exercised metadata reading and file signing for all four statuses in both account directions. Owners retained access, peers and anonymous callers were denied, and ordinary public-post metadata remained readable by the other member. All 65 checks passed.

The two accounts, sessions, profiles, asset rows, verification records and two PNG files were removed. Before/after existing-state fingerprints were identical:

`329df800f7467abc4caefbdba985a5b467fe1854c835df26e00dded0bb171e58`

## Current Remainder In A06/H03

No activation or aftertest remains for 003 or 004. The completed 154 reference/verification checks, earlier 227 direct-file checks and 9 cache observations are retained and are not a new full-scan queue. The last named A06 remainder is closed. M1 is not complete: C03 administrator actions, C05 successful worker operation/scheduling, H08 alarm/restore and native device evidence remain separate requirements.

No production activation, admin/MFA change, feature-flag change, worker execution or publication was performed.

## A06 Acceptance Reconciliation

This is a read-through of the existing acceptance criteria and retained deliveries, not a new scan or a claim that all application work is finished.

1. Active staging migration/function/RLS/bucket/job evidence: the existing preflight and storage reconciliation, followed by exact activation deltas and independent readbacks. Current parity is 193/193; successful worker scheduling is explicitly C05, not silently passed here.
2. Approved contract packages: chat, reports, reactions and media ID/reference packages are linked in the A06 plan row. Each delivered activation retains its approval, exact source and aftertest evidence; none is pending.
3. Member/concurrency contracts: the retained chat 59/59, reaction concurrency 253/253, RSVP 64/64, sharing and private-media suites cover the named account, history, receipt, lookup and signing boundaries. They were not rerun for this metadata policy.
4. Direct authorization: retained identity 86/86, report/attachment suites, privileged media 95/95, direct-file 227/227, reference 154/154 and metadata 65/65 results cover the named A06 boundaries. Successful existing-admin use remains C03; cached copies and physical devices are not claimed covered.
5. Actual rows and cleanup: the individual evidence files preserve before/after counts, independent fingerprints and fixture cleanup. This final round again has zero residue and unchanged existing state. Legacy API-only Prisma is outside the active Supabase release boundary stated in PLAN.md.

On this bounded evidence, A06 is VERIFIED. Reopen only for a relevant change or a reproduced defect, not because an older report contains a superseded remainder.

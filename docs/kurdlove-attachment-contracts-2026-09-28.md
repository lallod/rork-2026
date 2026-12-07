# A06: message and report attachment boundaries

Date: 28 September 2026. Environment: existing staging `jajzwkfwuoxkvisvznet`.
Delivery evidence under the single locked `PLAN.md`, not a new task queue.

## Current result

The owner explicitly approved the exact single-file staging activation and
aftertest. The migration is **activated and independently read back**, with
**68/68 live HTTP/Storage/RPC checks passing**. Staging has 173/173 migrations,
none pending. Production, existing user data, administrator/MFA and flags remain
unchanged. This is not a production deployment or complete A06 acceptance.

Historical evidence is retained: the corrected baseline had **39/48 passing
checks and nine overlapping failed assertions**, not nine independent defects.
The unchanged SQL then passed **55/55 rollback-only database checks** before
activation. Those results are not added to the aftertest count.

## Reproduced findings

[Live HTTP baseline](verification/a06-attachments-2026-09-28/http-baseline.json),
run `3047e468-6f6e-43bb-b0fd-e3ff719bce53`:

- An ordinary account can insert private media metadata claiming its own ownership
  while naming another fixture account's uploaded, not-yet-linked Storage file.
  Attaching that forged record to chat permits actual download of the other
  account's PNG bytes. This is a reproduced file-access defect, not just a guessed ID.
- An unrelated user can read approved private message/report media metadata via
  the broad public-profile visibility policy. The report itself and report file
  remain inaccessible; metadata exposure is distinct from file exposure.
- The message RPC accepts report-bucket assets, a path inconsistent with the
  selected asset, and raw media URLs. Direct message insertion can reference a
  foreign asset without inserting a guarded attachment record. These are missing
  server validation boundaries, even where existing Storage rules deny the file.

All requests used three fresh ordinary authenticated users, not a service-role
data client. The privileged key was restricted to exact fixture Auth creation
and deletion and validated file cleanup. SQL only prepared fixture profile
eligibility/matches, changed exact fixture states and cleaned fixture data.
No existing user's private file or message was retrieved.

Existing behavior that passed: sender/recipient image access, outsider/anonymous
file denial without the forged alias, owner retry access, private report row/file
access, foreign report evidence rejection, both block directions with fresh
downloads, and isolated message/attachment/asset soft-deletion boundaries.

## Test corrections

The [initial HTTP run](verification/a06-attachments-2026-09-28/http-initial.json)
recorded 14 failed assertions. Five are not additional confirmed application bugs:

- Direct message update returned no modified rows. The corrected test checks the
  database value independently instead of requiring an HTTP error response.
- Earlier negative sends that were incorrectly accepted had linked the same file
  multiple times. Deleting one link must not deny another valid link. State tests
  now use a separate image with exactly one independently counted attachment.
- Previously fetched authenticated download URLs returned bytes after blocking,
  while fresh cache-busted requests to an isolated object were denied. The corrected
  authorization test uses unique query values and no-cache/no-store requests.
  This does not promise revocation of cached copies or already-issued signed links.

The initial and corrected run results are both retained, not silently rewritten.

## Exact package

[Exact manifest](verification/a06-attachments-2026-09-28/candidate-package.json):
`supabase/migrations/202609280002_private_attachment_reference_guards.sql`.

- SQL SHA-256: `d2d3091761507fcae0504f411d9bab964b6d00074eace3bb6f494901f8ea7022`.
- Original baseline fingerprint: `5199b8f05b845abb0ed4736c184b50291f8ec5d57d751c05fadac1af35e2cdb1`.
- [Original policies/functions/triggers](verification/a06-attachments-2026-09-28/before.json).
- [Rollback reference](verification/a06-attachments-2026-09-28/rollback-reference.sql),
  not executed or automatically authorized.

The SQL adds private owner-folder validation, checks media references on direct
message writes, strengthens the existing attachment guard and includes path/URL
updates in its trigger. Two **restrictive** policies prevent general public-profile
visibility from exposing private metadata and reject already-existing forged chat
references at Storage. Existing policies still apply. Owner retry access remains.

Only message/report media is constrained by the new private-path rule. Public
media and vetted external public images are not migrated. No existing rows are
rewritten, no security policy is disabled, no client gains helper execution, and
the existing attachment helper's execute grants are retained. Buckets, feature
flags, administrator/MFA, worker schedules and production are unchanged.

## Candidate verification

[55/55 rollback checks](verification/a06-attachments-2026-09-28/rollback-pass.json),
run `55cae14c-0b90-43c7-9a97-e1d16b5f131a`, 21:19:44-21:20:01 UTC.
The earlier [54/54 run](verification/a06-attachments-2026-09-28/rollback-initial.json)
used identical migration SQL; the last run adds independent legacy-count readback.
The counts are not summed.

The transaction uses real PostgreSQL `authenticated`/`anon` roles and fixture JWT
claims, with explicit non-admin identity checks and savepoint recovery on expected
denials. It reproduces the baseline, applies candidate DDL inside the transaction,
tests the fixed boundaries, then unconditionally rolls back. It creates no real
Storage bytes and is not a deployed HTTP or native-device acceptance test.

Coverage includes the forged alias before/after, private metadata, direct message
and attachment edits, mismatched paths/buckets, raw/external URL overrides,
traversal/encoded/query path aliases, old malformed references, normal image,
voice and text RPC contracts, report submission, block directions, moderation,
soft deletion and restore compatibility. The voice check exercises its database
contract using fixture metadata, not recording/playback or audio decoding.

The recorded existing staging counts are all zero: private owner/path mismatch,
raw message URLs, raw attachment URLs and non-message-bucket attachments. They
remain zero after rollback. Independent reads find no fixture users, profiles,
assets, messages, conversations, reports, Storage metadata or candidate DDL.
Original policy/function/trigger/configuration fingerprints match after rollback.

**11/11 local tooling tests passed before activation**, covering staging pinning, fixture identity,
file/route constraints, service-key restrictions, rollback-only execution,
candidate SQL boundaries and exact consent cleanup scope.

## Fixture cleanup

Both live runs independently removed their three accounts and five/six uploaded
PNG files, including orphan-prone reports/conversations. Final inspection found
that legal-consent fixture rows are anonymized rather than cascaded by account
deletion. This is expected retention behavior, but insufficient test cleanup.

[Final cleanup receipt](verification/a06-attachments-2026-09-28/cleanup-final.json),
21:22:15 UTC, removes only the 30 fixture consent rows tied to the six recorded
IDs, exact test platform and fixture evidence. It first verifies the Auth identities
are absent and every selected row has the expected fixture markers. Accounts,
profiles, media, messages, consents and all 11 uploaded files are independently
confirmed absent. Existing users' consent history was not selected or modified.
The live probe now removes and checks its own consent fixtures on future runs.

The two postactivation runs each used three new ordinary accounts and six PNG
files. Both report independent zero-residue reads for Auth/sessions, profiles,
assets, reports, messages, conversations, attachments, matches, blocks, consents
and files. Across the four HTTP runs, all 12 disposable accounts and 23 uploaded
files have cleanup evidence. No existing administrator was used as a fixture.

## Approved activation

[Activation receipt](verification/a06-attachments-2026-09-28/activation-receipt.json),
run `0e320e6a-e857-4a8c-9c4f-6386b4156bc0`, 21:42:28 UTC.
Approval: **"Ja, aktiver og ettertest i staging"** in response to the exact
single-file staging question. The SQL checksum above was unchanged.

The activation tool pins staging/TLS, the exact manifest, SQL and baseline hashes,
refuses an already-installed package, and checks the fresh state again under
table/advisory locks. SQL and the one migration-ledger row commit atomically only
after catalog/data invariants and durable evidence succeed. A separate connection
confirms the committed result. An uncertain commit acknowledgement is never retried
automatically. The rollback reference was saved but not executed.

[Before](verification/a06-attachments-2026-09-28/activation-before.json) and
[after](verification/a06-attachments-2026-09-28/activation-after.json) confirm:
two restrictive policies, two non-client-callable trigger helpers, two added
triggers and one strengthened existing trigger/function. Other policy/function/
trigger definitions and existing execute grants are unchanged. Fingerprints of
media, messages, attachments, reports, profiles, Auth users and MFA factors are
unchanged. Buckets and feature flags are unchanged.

Committed schema fingerprint:
`88303858db5022e544e8d03cb8ad388db39ca212e070eba669901cdb37fd0322`.

## Live aftertest

[68/68 HTTP checks](verification/a06-attachments-2026-09-28/http-after-pass.json),
run `80edb875-c9c0-493b-afcc-378bb8ce0a80`, 21:46:05-21:46:26 UTC.
The probe verifies the exact deployed schema and ledger source checksum before
creating fixtures. Requests use actual ordinary JWTs and uploaded PNG bytes.

Coverage: private metadata denial, sender/recipient canonical image access,
foreign owner-folder aliases, wrong bucket/asset/path, direct message inserts,
direct attachment path/URL edits, raw URL overrides, ordinary text and voice
reference compatibility, private report submission/evidence, both block
directions, fresh downloads after soft deletion, hidden/rejected media and restore.
The voice check uses a PNG fixture to test the RPC reference contract; it does
not claim recording, playback, MIME validation or native audio acceptance.

The [first aftertest](verification/a06-attachments-2026-09-28/http-after-initial.json)
recorded 63/68 passes. The five new expectations were corrected, without changing
the migration or reducing existing access restrictions:

- Two anonymous metadata reads return HTTP 401, not an empty HTTP 200 array.
  Both are denial, but the first assertion only accepted the latter.
- Two report-file checks incorrectly expected uploader read access. The existing
  `storage_admin_read_reports_media` policy only allows administrator reads.
  Report upload/submission works without readback; the client report uploader
  returns asset ID/path, not a signed URL. The corrected test verifies continued
  denial to the reporter, not a newly granted permission. Actual admin review
  remains separate C03 evidence.
- A media-metadata PATCH returns HTTP 200 with zero changed rows. Independent
  database readback confirms the foreign path was not persisted. Empty updates
  are correctly distinguished from successful modifications.

**19/19 local tooling tests pass**: 13 probe/cleanup/response checks and six
atomic activation checks, including drift, wrong environment, changed SQL,
SQL/ledger/evidence failures, uncertain commit and admin/MFA/data preservation.
Server failures are not accepted as successful access denials.

## Remaining boundary

The historical [pending check](verification/a06-attachments-2026-09-28/migration-check-pending.json)
is superseded by the [postactivation read-only check](verification/a06-attachments-2026-09-28/migration-check-applied.json):
173 local / 173 applied / zero pending. No additional H03 approval or activation
is pending for this package. Future distinct changes need their own exact scope.

This delivery does not claim all A06 complete: synthetic-message media behavior,
uncovered shared-entity aliases/content boundaries, reactions, locked identity,
last RSVP place, deployed worker access and physical/native behavior remain under
the existing A06/T criteria. The delivered profile-photo and ordinary chat-history
packages are not reopened or repeated.

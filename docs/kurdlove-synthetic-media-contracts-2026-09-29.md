# A06: AI chat private media

Date: 2026-09-29 Europe/Oslo (database runs are dated 2026-09-28 UTC).
This is delivery evidence, not another plan. Active work and ordering remain in `../PLAN.md`.

## State

- Client fix implemented and locally verified; not published.
- The exact SQL candidate is now activated in staging after the owner's "Neste" following the
  single-file staging approval question. The earlier rolled-back candidate evidence is retained.
- Staging and local inventory both have 174 migrations; none pending.
- Real HTTP/Storage aftertest passed 65/65, including the actual client media resolver.
- No production, administrator, MFA, feature flag, worker, schedule or existing data change.
- Previously delivered ordinary chat, attachment and profile-photo packages remain delivered.

## Reproduced Findings

1. AI sends store `mediaAssetId` with no raw URL. The old history mapper ignored that asset ID,
   so an uploaded image/voice reference was not resolved when the conversation reopened.
   The first valid two-test client baseline passed 0/2: missing owned-image URL and rendered
   unverified raw historical URL. An earlier fixture missing `read: true` was invalid test data,
   not an application defect.
2. The existing AI send function checked media ownership and deletion only. Ordinary database
   identities could reference their report/public assets or hidden/rejected media and could
   supply raw external media URLs. Six baseline cases reproduced those overlapping gaps.
   Foreign-owner assets were already denied; this is not a claim of new foreign file access.
3. A separate A06 sharing boundary accepts a nonexistent event ID and arbitrary preview URL.
   It is recorded in `openSharedBoundary` in the database results. It is NOT fixed by this package.

## Changes

- `rork-2026-main/expo/lib/api/social.ts`: resolve AI history media using the captured account,
  exact requested asset IDs, own `message-media` storage, pending/approved status and canonical
  owner paths. Deleted, rejected, hidden, external, unrelated and malformed references are not signed.
- History and exact-message/report lookup use the same media resolution, including the legacy
  complete-history fallback. No raw URL fallback is rendered. Text-only pages avoid media queries.
- Duplicate IDs share one lookup/signature. Account or screen departure rejects late responses.
  Query/signing failure remains an error. Missing media does not remove the message text.
- A verified send receipt retains the sender's existing uploaded preview immediately after sending;
  the stored RPC payload uses the asset ID, not that preview URL.
- SQL candidate changes only the existing core AI-send validation block. Both the legacy endpoint
  and the V2 wrapper retain their signatures, grants, existing receipt fields and idempotency logic.
  The stricter guard runs before both fresh writes and retries. No old message is rewritten.
- One old send-test fixture now includes the already-required project field in its draft scope.
  No draft-storage or retry implementation was changed.

## Evidence

Artifacts: `verification/a06-synthetic-media-2026-09-29/`.

| Check | Result | Evidence |
| --- | --- | --- |
| Client image/voice, captured account, invalid metadata, lifecycle and fallback tests | 50/50 | `client-results.json` |
| Ordinary-role staging transaction | 48/48 control points | `database-results.json` |
| Probe and SQL scope safeguards | 9/9 | `probe-safety.tap` |
| AI history regression | 43/43 | `history-regression.json` |
| History account isolation regression | 89/89 | `account-regression.json` |
| AI send regression, local PostgreSQL engine and client | 68/68 | `send-regression.json` |
| Chat image/account regression | 61/61 | `chat-image-regression.json` |
| Activated Auth/HTTP/Storage aftertest and actual app media resolver | 65/65 | `http-aftertest.json` |
| Atomic activation and mutation guards | 6/6 | `activation-safety.tap` |
| HTTP fixture, target, credential and cleanup guards | 9/9 | `http-safety.tap` |
| Active Expo TypeScript, no emit | Exit 0 | Tool run; no diagnostics |
| ESLint on changed `lib/api/social.ts` | Exit 0 | Tool run; no diagnostics |

The 48 database controls include two fixture checks, seven baseline observations,
36 candidate checks and three cleanup checks. They are not 48 independent defects or live HTTP tests.
Candidate checks cover fresh writes, saved-attempt retries, legacy bypass, pending/approved image
and voice, unchanged valid receipts, deleted/hidden media, own-only history, denied direct INSERT,
unchanged execute grants and exact function-only schema difference.

Run: `4e342de5-b626-4967-8c76-5232cb09b46f`, staging `jajzwkfwuoxkvisvznet`.
The two disposable users and all media/message metadata lived only inside the rolled-back transaction.
Post-rollback independent reads found zero fixture users, profiles, assets and AI messages.
Existing data fingerprints and schema/flag/ledger fingerprints were identical before/after.
No actual Storage files or emailed users were created by this probe.

## Package Identity

- SQL SHA-256: `255880813c1dbdca689f77de5649cca563cfd301cafe5b5068fcc22eae42c04e`.
- Baseline fingerprint: `f8059af02115e636f55db8de27d5fd07b0a894888c9334d9cceeb25a16566e0a`.
- Successful probe SHA-256: `0ebecc35a33ef12f05f8c450c6b8c56d26a31ae99c4dba986e9143b357eb92e3`.
- Exact candidate/baseline/rollback references: `candidate-package.json`, `before.json`,
  `candidate-state.json`, `rollback-reference.sql`. The rollback file is a reference, not executed.
- Source fingerprints for the changed client/tests are in `source-manifest.json`.
  This is the historical candidate manifest. Activation sources and current documentation have
  their own fingerprints in `activation-source-manifest.json`; the client and SQL were not changed.

## Activation And Real Aftertest

Activation run: `7a3b082e-12d6-4a10-9e38-f5ab1c8f3466`.
Exact SQL/hash, approved baseline and fresh state under a short database lock were verified before
writing. SQL and its migration-ledger entry committed atomically after the precommit evidence was
stored. A separate read-only connection verified the committed definition and unchanged grants,
policies, triggers, bucket privacy, feature flags, existing users, MFA and media/message data.

Receipt: `activation/receipt.json`. After-state fingerprint:
`99926294d7a2ee4f88cda468417b88b7394fcf00b0fdf0114912b4f4710a5153`.
The earlier `candidate-package.json` remains a historical preparation record, not current status.

HTTP run: `eb23fd71-c3c4-4752-8d10-1423d9a05a41`.
Two fresh hidden ordinary member accounts authenticated with real user JWTs. Four PNG files and
one valid PCM WAV file were uploaded using the owners' tokens. Elevated credentials were used
only for creating and deleting revalidated disposable Auth identities and deleting exact registered
fixture files; they were not used for sending, reading, signing or uploading app content.

The 65 control points verify:

- Approved image and voice, pending image, exact saved-attempt retries, reopened exact history,
  unchanged text and the legacy history endpoint.
- Actual `social.ts` media resolution and `mediaUrls.ts` signing through the installed Supabase SDK,
  with ordinary-account requests constrained to the test records and paths. The resulting signed
  URLs return byte-identical PNG/WAV content. The local 50-test account/lifecycle evidence is retained.
- Other-account and anonymous denial for history, metadata, signing and fresh file downloads;
  private bucket public-URL denial and account-scoped client resolution.
- V2/legacy rejection of foreign assets, report evidence, raw URLs and raw overrides; rejection of
  owner-folder aliases and direct message table writes.
- Hidden, rejected and deleted media deny new sends and saved-attempt retries. App history preserves
  text but omits unavailable media. Restoring the same fixture reuses the original receipt and image.
- No raw URI from denied attempts persisted. Test cleanup restored the pretest data fingerprints
  and left the activated schema, grants, flags and ledger unchanged.

Cleanup independently found zero test users, sessions, profiles, assets, AI messages/interactions,
consents or Storage objects. Both accounts and all five uploaded files were removed. The actual
HTTP run had no failed checks and required no additional SQL change.

## Test Setup Corrections

- `preflight-failure.json`: first target lookup called an auth-dependent internal helper without
  an ordinary identity and found no target. No fixture or candidate changes were made.
- `helper-permission-failure.json`: the next attempt directly called that internal helper as an
  ordinary role, correctly denied with 42501. Fixed the probe to use the public history endpoint;
  no grant was relaxed. All fixtures were rolled back and independently checked absent.
- `send-fixture-failure.json`: initial send regression 65/68; three fixtures used obsolete four-field
  draft scopes. Adding the existing project field restored all 68 checks without changing app logic.
- Node's isolated test runner hit `spawn EPERM`. Running the same `node:test` file directly executed
  all nine checks successfully. This did not require relaxing a security policy.
- While building the activation verifier, one local mutation test tried to replace an already empty
  policy list with another empty list. Corrected it to add an unexpected policy. All six verifier tests
  passed before activation; no database attempt was made with the faulty test expectation.

## Boundaries Not Yet Proven

- Browser/native visual rendering and physical audio playback in the final installed candidate.
- Already issued signed URLs can remain usable until expiration; no instantaneous revocation claim.
- Shared entities and their preview URLs, plus the other explicit A06 remainders in `PLAN.md`.
- No new fullscan, admin test account, new plan, commit, push, production migration or app publication.

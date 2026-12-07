# Device Storage and Backup Review

Date: 27 September 2026. Scope: active Expo app, direct local-storage callers, generated native backup configuration and alternative API credential persistence.

Current B05 follow-ups: [registration/onboarding encryption](#b05-registration-and-onboarding-encryption-3-october-2026),
[message outbox encryption](#b05-message-outbox-encryption-3-october-2026),
[chat draft/recovery encryption](#b05-chat-draft-and-recovery-encryption-3-october-2026),
[local message encryption and cover-reference repair](#b05-local-message-encryption-and-cover-references-3-october-2026),
[media-upload recovery encryption](#b05-media-upload-recovery-encryption-3-october-2026), all 3 October,
and [story journal encryption](#b05-story-journal-encryption-4-october-2026),
[verification attempt encryption](#b05-verification-attempt-encryption-4-october-2026),
[device-local profile encryption](#b05-local-profile-encryption-4-october-2026) and
[local preference encryption](#b05-local-preferences-encryption-4-october-2026),
[profile commit fixes](#b05-local-profile-commit-fixes-4-october-2026) and
[local social encryption](#b05-local-social-encryption-4-october-2026), all 4 October.
The original inventory and sequence below are historical evidence, not a second work queue.

Follow-up: [native API logout recovery](kurdlove-api-logout-recovery-2026-09-27.md) adds the removal marker and restart/retry behavior listed as open in this historical review. [API credential project isolation](kurdlove-api-auth-project-scope-2026-09-27.md) adds provider/backend binding and explicit native key policy, without importing or deleting unbound legacy credentials. [Native push installation storage](kurdlove-push-installation-storage-2026-09-27.md) adds device-bound key policy, identity-preserving migration and verified retry bookkeeping. Push metadata isolation/account pinning, iOS event-cover exclusion, encrypted draft migration and physical acceptance remain open. Each follow-up records its own evidence and boundaries; the inventory below records the original review state.

Status: the backup policy and a reproduced plaintext-token fallback are fixed locally. This is not encrypted storage for every local record, physical-device acceptance or launch approval. No backend changes, publication, real account mutations, commit or push were performed.

## What Changed

### App-Owned Native Backup Policy

Before the change, the installed Expo plugin pipeline produced `android:allowBackup="true"`, with the standard SecureStore backup resource references. Those installed resources included shared preferences and excluded SecureStore. This review does **not** establish that every database, draft or media file was previously included in backup.

The app now explicitly sets `android.allowBackup=false`, disables SecureStore's automatic backup configuration and registers `plugins/withPrivateDeviceBackup.cjs` last. The app-owned XML files exclude all nine supported domains (`root`, `file`, `database`, `sharedpref`, `external`, and their four device-protected equivalents) at `.`. Legacy backup, cloud backup and device transfer have separate verified rules. The plugin rejects unknown conflicting rules and custom backup agents instead of silently replacing them.

The separate transfer rules matter because some Android manufacturers can allow device transfer even when `allowBackup` is false. The reviewed configuration covers the traditional cloud/device-transfer domains; newer cross-platform transfer modes and manufacturer implementations still need explicit validation. [Android backup documentation](https://developer.android.com/identity/data/autobackup).

iOS now explicitly sets `RCTAsyncStorageExcludeFromBackup=true`. The installed AsyncStorage 2.2.0 implementation already defaults to excluding its directory, so this makes existing behavior explicit and regression-tested rather than introducing protection that was entirely absent.

These native configuration changes require a new app binary. An OTA JavaScript update or Expo Go session does not apply them. Custom backup rules must continue excluding SecureStore data. [Expo SecureStore configuration](https://docs.expo.dev/versions/latest/sdk/securestore/).

### Alternative API Token Fallback

The previous `lib/api/client.ts` treated unavailable or failed native SecureStore availability checks as permission to use plaintext AsyncStorage. The actual-source tests reproduce that risk on both iOS and Android.

Native credential reads/writes now fail with the existing translated secure-storage error when SecureStore is unavailable. They never fall back to plaintext persistence. Migration of an existing plaintext token requires working SecureStore and writes the secure copy before removing the original. Failed writes clear only their own in-memory credential revision; a newer successful login survives an older failure. Native storage errors are sanitized, while the normal web storage path remains unchanged.

This does not implement durable interrupted-sign-out recovery. If secure deletion cannot finish, an older persisted credential can still remain for a future process. That is an explicit next item, not a completed property of this patch.

## Direct Storage Inventory

The source scan found 44 direct callers in the active app's `app`, `components`, `contexts`, `lib`, `constants` and `types` roots. Paths below are relative to `rork-2026-main/expo`. This is a direct-call inventory, not a claim that dependencies, OS caches or server storage have no other persistence.

| Area | Direct callers |
| --- | --- |
| App preferences/access | `contexts/ThemeContext.tsx`, `contexts/LanguageContext.tsx`, `contexts/AppAccessContext.tsx`, `app/settings-detail.tsx`, `lib/settings/localPreferences.ts` |
| Auth/verification | `lib/api/client.ts`, `lib/supabase/authStorage.ts`, `lib/supabase/verificationAttempt.ts` |
| Registration/profile | `lib/onboarding/registrationDraft.ts`, `lib/onboarding/onboardingDraft.ts`, `lib/profiles/localProfiles.ts`, `lib/profiles/localCurrentUser.ts` |
| Messages | `lib/messages/chatDraft.ts`, `lib/messages/messageOutbox.ts`, `lib/messages/localMessageStorage.ts`, `lib/messages/localThreads.ts`, `lib/messages/localSendAttempts.ts`, `lib/messages/localRequests.ts` |
| Events | `lib/events/localEventCover.native.ts`, `lib/events/localEventRecovery.ts`, `lib/events/localEventVisibilityState.ts`, `lib/events/localEvents.ts`, `lib/events/localRsvps.ts` |
| Feed | `lib/feed/localFeed.ts`, `lib/feed/localComments.ts`, `lib/feed/localCommentLikes.ts`, `lib/feed/localLikes.ts`, `lib/feed/localHiddenPosts.ts`, `lib/feed/localStoryLikes.ts` |
| Stories/media | `lib/stories/storyPublicationJournal.ts`, `lib/media/mediaUploadRecovery.ts` |
| Questions | `lib/questions/localQuestions.ts`, `lib/questions/localAnswers.ts` |
| Services/membership | `lib/services/localServices.ts`, `lib/services/localServiceReviews.ts`, `lib/services/localServiceReviewState.ts`, `lib/membership/localMembership.ts` |
| Social/moderation | `lib/social/localDatingActions.ts`, `lib/social/localFollows.ts`, `lib/social/localSaved.ts`, `lib/moderation/localModeration.ts` |
| Notifications | `lib/notifications/localNotifications.ts`, `lib/notifications/pushNotifications.ts`, `lib/notifications/pushNotifications.web.ts` |

### Current Protection Boundaries

| Storage | Current protection | Still required |
| --- | --- | --- |
| Supabase native auth | Authenticated ciphertext in AsyncStorage; encryption key in device-only SecureStore; existing migration/removal protocol | Real restart, OS lock, reinstall and backup/restore acceptance |
| Alternative API native auth | SecureStore, now mandatory; guarded migration of a legacy plaintext token | Durable logout marker/restart recovery, project binding and reviewed key accessibility/migration |
| Native event recovery journal | Authenticated ciphertext, device-only SecureStore key and project/owner context | Physical acceptance and coordination with its separate cover files |
| Registration/profile/chat drafts, outbox and most other local stores | Schema, ownership and concurrency controls vary by store; generally plaintext AsyncStorage | Versioned application-layer encryption with data-preserving migration; backup exclusions alone are not encryption |
| Push installation identity | Native SecureStore using default accessibility; other registration/removal state in AsyncStorage | Key accessibility and transfer/reinstall lifecycle review |
| Web records | Existing browser storage; native SecureStore encryption is not applied | Separate threat model, shared-device logout and retention review; do not advertise native guarantees on web |
| Native event covers | Owned files under `Paths.document/kurdlove-event-covers-v1`; Android file domains covered by the new policy | No explicit iOS per-directory/file backup exclusion found; needs native implementation and tests |

The iOS event-cover gap is separate from AsyncStorage. Apple's per-resource backup-exclusion attribute must be applied to the actual files/directories and maintained after relevant file operations. Moving durable recovery files to an evictable cache is not a safe substitute. [Apple backup-exclusion attribute](https://developer.apple.com/documentation/foundation/urlresourcekey/isexcludedfrombackupkey).

`lib/media/mediaUploadRecovery.ts` also has a legacy global cleanup queue with user IDs, bucket/path metadata and no project-bound address. Its invalid-record handling and server cleanup side effects need a dedicated review before encryption or migration. This turn did not rewrite it.

Secondary file-lifecycle callers include `lib/privacy/personalDataExportCache.ts`, `lib/media/releaseSanitizedImage.native.ts`, `lib/messages/chatDraftCopyExport.ts`, `lib/messages/chatDraftDataExport.ts` and `lib/api/dataExport.ts`. Cache files and externally shared copies have different lifetimes; shared copies cannot be revoked by local draft deletion. Direct app searches did not find a separate IndexedDB/MMKV/SQLite/query-cache persister, but dependencies may use these mechanisms internally.

## Verification

| Check | Result and evidence |
| --- | --- |
| New backup-policy cases | 19/19 PASS; `tmp/device-backup-policy-8SDcxg/results.json` |
| New API credential-storage cases | 24/24 PASS; final scan `api_auth_storage.log` |
| Final selected scan | 21/21 PASS; `tmp/master-scan/2026-09-27T16-04-34-017Z-2284c941/results.json` |
| Existing API session races | 18 cases PASS in one additional group; `tmp/master-scan/2026-09-27T16-05-15-700Z-ab39ca45/results.json` |
| Normal platform exports | Web, iOS and Android PASS; `tmp/device-storage-policy-export-2026-09-27/metadata.json` |

The final evidence covers 22 distinct selected groups out of 227 registered groups, not a full master scan. TypeScript, lint, config/routes/runtime, language coverage, auth contracts, Supabase auth-storage behavior and the affected draft regressions passed. The new backup tests run the installed Expo mod compiler against isolated native-project fixtures, parse both XML resources, test repeated generation and inspect the full app plugin pipeline. They are stronger than string-only config checks, but do not run an Android OS backup or iOS restore.

An initial scan failed because the new isolated token-storage fixture touched the auth storage key outside the scanner's explicit allowlist. The exact fixture file was added to that architecture allowlist; all actual-secret pattern checks remain enabled. The final rerun passed. Tests use fabricated credentials and in-memory stores, not real accounts.

The exports were produced with demo mode and E2E authentication disabled. Existing Sentry organization/project configuration warnings remain. JavaScript/Hermes export success is not proof that a signed native binary contains or enforces the new backup policy. No new UI/browser or physical-device acceptance was claimed for this nonvisual change.

## Remaining Sequence

1. Fix interrupted alternative API logout across process restarts without reviving old credentials. Review project binding and key accessibility, including the push installation ID. Preserve older data when its origin is unproven.
2. Add and test native iOS backup exclusion for durable private event covers, including existing files and replacement writes. Keep recovery paths valid and expose exclusion failures honestly. This requires a custom native build, not Expo Go alone.
3. Introduce a versioned encrypted storage adapter for current, proven registration/profile drafts first. Follow the existing authenticated-encryption and SecureStore patterns; do not replace every AsyncStorage caller blindly.
4. Make migration resumable: preserve originals until the encrypted copy can be read and authenticated; retain revision/reset/deletion semantics, exact owner/project scope and stale-writer protection. Unknown legacy records remain unopened. Test key loss, failed writes, lost acknowledgements, process death and cooperating tabs separately.
5. Extend protection store by store to chat/outbox/recovery metadata and relevant local/demo data. Coordinate encryption-key retirement with send receipts and deletion markers so cleanup cannot resurrect an earlier operation or destroy a retryable message.
6. Build signed native test candidates and exercise backup/restore, reinstall, transfer, locked/unlocked devices and process death on iOS and Android. Include newer cross-platform/OEM transfer behavior. Existing backup copies, shared exports and forensic disk remnants are not erased by this policy.

Legacy ownership/recovery, provider/staging tests, operator/legal decisions, monitoring, prepared-but-unapplied SQL and the wider app/admin plan remain open as recorded on the original review date. See the current remainder in [the single plan](../PLAN.md); newer delivery evidence supersedes this historical sequence.

## B05 Registration and Onboarding Encryption, 3 October 2026

Delivered locally for only `lib/onboarding/registrationDraft.ts` and `onboardingDraft.ts`, using
`draftEncryption.ts`. The profile-edit helper is in-memory form state, not a separate persisted
draft rewritten by this change. Existing native auth, push identity and event recovery encryption
were read as patterns, not reimplemented. No backend, account, admin, feature-flag, environment-file,
dependency or production changes; no commit, push, EAS Update or publication.

### Storage Contract

- Native draft payloads use the installed Expo Crypto AES-256-GCM implementation. A distinct
  256-bit key per canonical draft address is stored in SecureStore with
  `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`; the payload is not stored in SecureStore.
- Versioned authenticated context binds the format version and exact storage address. Profile
  addresses retain project, local/live mode and owner. Registration remains an anonymous,
  project-scoped device draft; this does not invent verified account ownership for it.
- Ordinary loading migrates only a fully validated current v2 plaintext envelope. The original
  is replaced in the same storage item only after saving/re-reading the key and successfully
  authenticating the candidate ciphertext. Single-item replacement avoids two independently
  authoritative plaintext/encrypted records and a delete-before-commit window.
- Revision, reset ID and completion tombstones are unchanged inside the ciphertext. Writes
  recheck the captured storage bytes and current account before commit and verify saved bytes
  afterward. Lost acknowledgements are accepted only when exact intended bytes can be read back.
- Key loss, unavailability, wrong keys, invalid tags, unknown encryption versions and recognized
  truncated encrypted headers block restore/write/review without replacing the original bytes.
  There is no plaintext fallback or automatic reset of an encrypted record.
- Review stays read-only. Previously supported explicit disposal of damaged canonical plaintext
  remains available; review does not automatically migrate it. Foreign, unbound and global old
  drafts are not imported, decrypted or erased. Web persistence remains its existing plaintext
  browser contract and is not advertised as native encrypted storage.
- Account deletion overtaking a migration receives the same exact deletion-marker check and
  late-write removal as an ordinary save. This race failed in both simulated native platforms
  during development and was corrected before the final results.

### Verification and Boundaries

- [96/96 new actual-source checks and source hashes](verification/b05-drafts-2026-10-03/results.json):
  iOS/Android adapter branches, migration, read-only review, key/write failures, restart, late writes,
  damaged/future/oversized records, account departure, deletion, timeout, authenticated-address
  transplantation, large Unicode content and unchanged web behavior.
- [Six affected regression groups](verification/b05-drafts-2026-10-03/regression-scan.json) cover
  registration safety/cleanup, onboarding safety/cleanup/repair and the new encryption group.
  Detailed group logs are retained beside the summary. The final combined total is 303 checks.
- [Additional checks](verification/b05-drafts-2026-10-03/checks.json): Expo TypeScript, scoped lint,
  source-secret scan, runner-policy tests and ten existing edge-regression checks pass.
- [Normal export identities](verification/b05-drafts-2026-10-03/exports.json): local web plus
  iOS/Android Hermes exports, test-auth/QA overrides off. The pre-existing Sentry org/project
  warning remains C05. Exports are not signed native installations or on-device crypto proof.

Tests execute the actual draft/session source with authenticated Node AES-GCM and simulated
SecureStore/AsyncStorage. They do not execute iOS Keychain, Android Keystore, a real process kill,
OS backup, low-disk hardware behavior or a physical device. The installed Expo AES API contract
and default 256-bit key size were checked locally; native behavior remains T19.

The same-runtime store queues and browser locks are retained. This is not a claim of atomic
compare-and-set across independent native JS engines, resistance to arbitrary full-device
snapshot rollback, or secure erasure of old disk pages/backups/exported copies. Device-only keys
are not rotated/deleted opportunistically during draft retirement: doing so could invalidate a
newer writer. An empty tombstone or verified account deletion removes the live payload; encrypted
forensic remnants and key-retention policy are separate from that logical deletion guarantee.

Initial aggregate/secret-check attempts lacked permission to spawn Git/Node subprocesses; their
errors were not counted as product results. Authorized local reruns passed. No live staging probe
was needed for this local-only change.

### Remaining B05 Scope

Continue with still-unprotected sensitive message drafts/outbox/recovery and relevant local
stores, one documented store boundary at a time. Private event-file iOS backup exclusion remains
unimplemented. Physical key/backup/reinstall/transfer/process behavior remains T19. None of these
are closed by the registration/onboarding delivery. `PLAN.md` remains the only execution plan.

## B05 Message Outbox Encryption, 3 October 2026

This next local delivery protects `lib/messages/messageOutbox.ts`: the current v3, project/sender/
recipient-bound outbox for the Supabase and alternative API paths. It reuses the existing
`lib/onboarding/draftEncryption.ts` adapter without changing its registration/onboarding defaults.
The adapter now additionally lets a caller retain the existing distinction between an uncertain
new append and a verifiably durable confirmation when a storage acknowledgement is lost.

### Outbox Contract

- Native payloads, fingerprints, shared-content fields, message IDs, draft generation bindings,
  confirmation receipts and stopped-attempt decisions are authenticated ciphertext at rest.
  AES-256-GCM, device-only SecureStore key policy and exact-address authenticated context are
  the same as the previous delivery. Storage addresses and deletion markers are still metadata,
  not encrypted message payloads. This is not end-to-end message encryption.
- A normal load migrates an existing plaintext v3 queue only after its project, owner, recipient,
  schema, fingerprints, unique IDs, capacity and replay eligibility have passed the existing
  checks. It preserves the exact decoded JSON bytes, original client IDs and confirmed state.
  The verified encrypted candidate replaces the original at the same address. Migration is lazy
  when that queue is opened; unopened queues are not claimed to have already migrated.
- Unproven v1/v2 records, foreign or malformed records and old API attempts needing delivery
  review are not silently promoted or sent. Their old protection remains. Encryption does not
  prove the origin or delivery status of an older message.
- Writes compare the exact captured stored bytes, check account/deletion state immediately
  before commit and verify the saved bytes afterward. A lost new-append acknowledgement still
  rejects preparation, so the caller does not immediately send; reopening reuses the durable
  original ID. Confirmations reconcile only an exact saved result. Completed queues retain an
  encrypted empty completion record instead of reactivating older queues.
- Review remains read-only. Explicit export of a reviewed uncertain API queue intentionally
  yields its decoded JSON for the existing recovery-file workflow; the stored queue remains
  encrypted. Account/current-screen checks apply after decryption. Stopping reviewed attempts
  keeps the messages and the decision together in an encrypted queue; it does not claim delivery.
- Missing/unavailable/replaced keys and malformed/tampered/future/truncated ciphertext block
  restore, mutation and review without plaintext fallback or key replacement. The existing retry
  screen does not dispatch a message when the encrypted queue cannot be read.
- Account deletion can remove a canonical owned queue without its encryption key, and still
  preserves foreign/ambiguous/unbound data. The post-write deletion guard runs on both success
  and error, including failed crypto readback, so a late commit cannot leave a resurrected queue.
- Web retains its JSON storage and existing acknowledgement semantics, with the same snapshot
  and verified-write guards. It never invokes native secure storage. No web-encryption claim.

### Outbox Verification

- [105/105 new actual-source checks with source hashes](verification/b05-outbox-2026-10-03/results.json):
  iOS/Android adapter branches, both providers, normal lifecycle, identical-ID retry, plaintext
  migration, crypto/storage interruptions, unavailable/lost/replaced keys, integrity failures,
  account/project/recipient transplantation, account deletion during crypto/commit/readback,
  unknown-delivery review/export/stop, large Sorani content, same-runtime concurrency, actual
  retry-screen callbacks and unchanged web storage.
- [11/11 selected regression groups](verification/b05-outbox-2026-10-03/regression-scan.json) pass:
  the new outbox checks; the previous 96 draft-encryption checks after the optional adapter
  parameter; outbox recovery, project scope, deletion and uncertain review; chat/outbox recovery;
  chat draft project scope; story replies; account isolation; and the existing source-marker/pure
  queue checks. Group logs are adjacent to the summary. This is not a new full-app scan.
- [TypeScript, scoped lint, runner policy and source-secret checks](verification/b05-outbox-2026-10-03/checks.json)
  pass. No scanner exclusions or safety assertions were weakened.
- [Local iOS/Android Hermes and web exports](verification/b05-outbox-2026-10-03/exports.json) pass
  with QA/test-auth overrides off. Existing Sentry org/project warning remains C05; no new build
  failure remains from this delivery.

[The initial 91/93 result](verification/b05-outbox-2026-10-03/initial-results.json) records two
incorrect test-size assumptions: the large Unicode fixture was smaller than the boundary it
was meant to cross. Increasing that fixture exercised the intended encrypted-size boundary;
no application fix was needed for those two failures. Additional cases bring the final total
to 105. Initial aggregate/native-export attempts were blocked by Windows sandbox `spawn EPERM`;
authorized local reruns passed. These environment failures are not product-test results.

As before, tests execute actual application source and authenticated Node AES-GCM but simulate
SecureStore/AsyncStorage and runtime restarts. They do not establish hardware-backed native key
behavior, physical process death, native per-record storage limits, OS backup/restore, reinstall,
cross-device transfer or arbitrary independent-engine atomic compare-and-set. Same-runtime
queues, snapshot checks and injected cross-runtime deletion interleavings are the tested bounds.
There is no guarantee against full-device rollback or forensic recovery of earlier plaintext
pages/backups. Keys are not retired opportunistically. Explicitly exported plaintext files have
their separate, previously documented lifecycle and cannot be revoked once shared.

No backend/schema, environment files, admin/MFA, real account, feature flag, dependency, UI,
transport protocol or publication changed. No message was sent to a real recipient, and no
commit/push, EAS Update or Expo tunnel activation was performed by this delivery.

The active-draft/recovery follow-up is delivered below. Outbox verification above remains valid
within its recorded source and test boundaries; it is not a request to repeat that work.

## B05 Chat Draft and Recovery Encryption, 3 October 2026

This bounded delivery covers `lib/messages/chatDraft.ts`, using the same encryption adapter
without changing it. It protects active native chat drafts, generation/context receipts and
recovery copies. UI layout, network sends, server authorization and admin are unchanged.

### Chat Draft Contract

- New native values use AES-256-GCM and the existing device-only SecureStore key policy.
  Authentication binds each record to its exact project/account/conversation/context/copy
  address. Addresses and account-deletion markers remain readable metadata, not message text.
- Opening an active draft validates its existing schema and ownership before replacing valid
  legacy plaintext at the same address. Recovery-copy listing likewise migrates only recognized
  owned envelopes. Exact original JSON bytes are retained inside the authenticated value.
  Migration is lazy: unopened legacy values are not claimed to be encrypted already.
- Inspection, the account inventory and raw recovery-archive review remain read-only. Unknown,
  foreign, unbound and malformed legacy data is preserved. Explicit repair of previously
  supported broken plaintext still requires a durable recovery copy before replacing the active
  draft. A missing key or damaged ciphertext cannot authorize that repair path.
- A recovery copy preserves the exact prior active bytes, even when those bytes are already
  ciphertext. Reading its saved text uses the original active address for authentication.
  The outer copy and the selected current text remain recoverable if the inner original's key
  is unavailable; the listing marks the unresolved original, and copy deletion is blocked.
- Active state retains both the stored snapshot and its decoded generation. Late receipts,
  lost acknowledgements, repeated finalization and concurrent typing retain the existing
  generation rules. An old receipt does not clear a newer draft. A failed repair can retry the
  same durable backup and generation rather than create a new authoritative attempt.
- Every encrypted write checks the original stored bytes and current account before commit.
  Post-write deletion checks also run after failed acknowledgement/readback. A verified account
  deletion erases canonical owned active/copy records without requiring decryption; it does not
  erase other owners or claim ownership of ambiguous legacy records.
- Unreadable-copy disposal now authenticates native copies before classifying them. Neither an
  unreadable outer ciphertext nor an unavailable encrypted original is treated as empty data.
  A genuinely empty authenticated copy can still be explicitly reviewed and removed.
- Selected-text export intentionally yields the selected readable text through the existing
  export workflow. The raw recovery archive retains the exact stored bytes, including ciphertext;
  no key is exported. It is an evidence/recovery archive, not portable cross-device decryption.
  Existing count/size limits reject oversized archives rather than silently truncate them.
- Web keeps its JSON storage contract and never calls native key APIs. This work is neither
  browser-at-rest encryption nor end-to-end message encryption.

### Chat Draft Verification

- [87/87 actual-source encryption checks and source hashes](verification/b05-chat-drafts-2026-10-03/results.json)
  cover iOS/Android adapter branches, legacy migration, Sorani text, restart, each crypto/key
  interruption, missing/replaced/invalid keys, damaged/truncated ciphertext, address transplant,
  concurrent typing, matching/old/image receipts, exact-original backup, interrupted repair,
  selected-text/raw export, disposal, stale review and cross-runtime account deletion.
- [21/21 selected regression groups](verification/b05-chat-drafts-2026-10-03/regression-scan.json)
  cover the new checks, prior onboarding/outbox encryption, draft persistence/project/deletion,
  route/repair/copy/library/export/disposal flows, send finalization, outbox and story recovery,
  local send recovery, account isolation and write contracts. Group logs are retained beside
  the aggregate. Existing fixtures explicitly use the real adapter's web branch; new native
  checks use its authenticated Node AES-GCM fixture. No assertions or exclusions were weakened.
- [TypeScript, scoped lint, runner-policy and source-secret checks](verification/b05-chat-drafts-2026-10-03/checks.json)
  pass. [iOS/Android Hermes and web exports](verification/b05-chat-drafts-2026-10-03/exports.json)
  pass with QA/test-auth overrides off and network-disabled Expo export. The existing Sentry
  organization/project warning remains C05. Initial Hermes export hit sandbox `spawn EPERM`;
  the authorized local rerun passed. That environment error is not a product-test failure.

These tests execute actual source with real Node AES-GCM and simulated OS storage, not a signed
native application or physical Keychain/Keystore. Physical process death, per-record native limits,
OS backup/restore/reinstall/transfer and unavailable-device behavior still require T19. Same-runtime
serialization and specific injected cross-runtime deletion interleavings are covered; arbitrary
independent-engine atomic compare-and-set is not promised. Earlier plaintext disk pages/backups,
full-device snapshot rollback and already-shared exports are outside this protection. Per-address
keys remain retained, avoiding premature invalidation of receipts and preserved original copies.

No dependency, environment file, backend/schema, real account, admin/MFA, feature flag or publication
changed. No real message, commit/push, EAS Update or Expo tunnel activation was performed.

The related local-message follow-up and a reproduced cover-reference integration defect are
documented below. The earlier results remain historical evidence for their recorded source;
they did not exercise the encrypted adapter together with native durable cover ownership.

## B05 Local Message Encryption and Cover References, 3 October 2026

### Double-Check and Reopened Boundary

The previous delivery's recorded source hashes and results were checked before editing. A new
actual-source integration test then reproduced one defect on both simulated native platforms:
the encryption adapter wrote directly to AsyncStorage, bypassing the durable image-reference
wrapper. Once a temporary image lease ended, cleanup could remove a managed event image still
referenced by encrypted data. The [0/2 baseline](verification/b05-local-messages-2026-10-03/cover-baseline.json)
is preserved. This concrete defect reopens only that B05 integration boundary, not the completed
screen/picker work or the full A04 scan. Earlier draft/outbox/chat crypto tests had used the
generic cover-storage wrapper and therefore did not prove native image retention.

The adapter now supplies the plaintext reference source in memory to the native wrapper before
persisting ciphertext. Native hashed file-owner markers, not message contents, retain the files.
Confirmed replacement/removal reconciles that exact store's markers; uncertain writes retain
the conservative ownership behavior. A chat recovery copy also retains references from its
decrypted original under the backup's own identity, while preserving the original ciphertext
bytes inside the copy. Replacing the active draft therefore does not orphan its backup image.

Reading existing encrypted data repairs missing file claims only while the exact stored bytes
still match. Reading a backup also resolves the nested original's references. This is add-only
file metadata repair: it does not rewrite the payload or release claims. The earlier description
of inspection as read-only now means **payload-read-only**, not zero native filesystem writes.
Unavailable originals remain unresolved and cannot authorize copy disposal or blind migration.
Unopened old encrypted records have not all been repaired; already-deleted files are not restored.

### Local Message Contract

- `localMessageStorage.ts` now protects the existing `localSendAttempts.ts`, `localThreads.ts`
  and `localRequests.ts` records on iOS/Android using the shared AES-256-GCM/device-only key
  adapter. No network transport, recipient delivery, server permission or UI was redesigned.
- Existing canonical project-bound addresses are authenticated. Send attempts additionally bind
  owner and recipient. Threads and requests retain their existing project-wide record layout
  containing multiple local owners, with unchanged validated owner filtering. This does not
  claim separate cryptographic keys per owner inside those shared records.
- Each caller validates its complete existing schema before lazy same-address migration.
  The migration encrypts exact original JSON bytes; it does not normalize away unknown fields,
  request decisions, legacy display timestamps or unassigned legacy request rows. Unproven old
  global stores remain quarantined and unopened. The legacy-address guard is rechecked after
  asynchronous encryption and before commit.
- All write/cleanup consent snapshots use physical stored bytes, including ciphertext, rather
  than decoded JSON. ID, draft generation and durable confirmation remain stable across restart
  and lost acknowledgement. Recovery settles confirmed sends; it does not automatically send
  pending or unbound messages.
- Request acceptance keeps its prepared/thread/completed stages and the exact accepted-message
  timestamp. Retry after interruption at any stage does not add a duplicate. Count-only cleanup
  review does not migrate or rewrite its payload. Confirmation preserves other owners, pending
  requests and accepted conversation history, and requires a fresh review after uncertainty.
- Native records have a 4,000,000 UTF-16-code-unit decoded bound and a separately expanded
  encrypted-envelope bound. Oversized input is rejected and retained, not truncated. This is
  an application limit, not proof of a device's native per-record capacity.
- Missing, changed or unavailable keys and damaged ciphertext do not become empty stores or
  authorize replacement. Existing local/demo lifetime contracts remain separate from live
  account deletion. Keys are not retired while receipts or exact-original copies may need them.
- Web retains the prior JSON contract and browser locking. Native encryption and file-claim
  APIs are not applied there; this is not browser-at-rest or end-to-end message encryption.

### Verification and Limits

- [107/107 new local-message checks](verification/b05-local-messages-2026-10-03/results.json):
  three stores on both adapter platforms, migration/restart, each key/crypto interruption,
  key loss/replacement, ciphertext damage/truncation, address transplant even with a copied key,
  late unbound legacy insertion, exact send identity/recovery, request-stage interruption,
  cleanup consent, stale context, foreign-owner preservation, Sorani size bounds and web behavior.
- [12/12 encrypted native cover integration checks](verification/b05-local-messages-2026-10-03/cover-results.json):
  lease release/confirmed clear, actual outbox-to-thread handoff, encrypted-original backups,
  existing encrypted-record/backup claim repair and no claim revival by candidate authentication.
- [21/21 selected regression groups](verification/b05-local-messages-2026-10-03/regression-scan.json)
  pass. They include the two new groups, previous registration/outbox/chat crypto checks,
  native durable image ownership, local project/coordination/time/request/cleanup/send recovery,
  foreground/story recovery, chat copy management/export/disposal and account deletion. Logs
  are preserved beside the summary. This is an affected-surface selection, not a new full scan.
- [TypeScript, scoped lint, runner-policy and source-secret checks](verification/b05-local-messages-2026-10-03/checks.json)
  pass. [Local iOS/Android Hermes and web exports](verification/b05-local-messages-2026-10-03/exports.json)
  pass with test-auth/QA overrides and network access disabled. Existing Sentry configuration
  warnings remain C05. [Changed source/test hashes](verification/b05-local-messages-2026-10-03/sources.json)
  identify this delivery; they are not a whole-repository release identity.

The [initial 105/107 result](verification/b05-local-messages-2026-10-03/initial-results.json)
had two too-small Unicode fixtures that did not cross the intended ciphertext boundary. The
fixture was increased, not an application limit weakened. That edit occurred during the first
run; its end-of-run test-file hash is not proof of the initial fixture version. The final result
was rerun against unchanged source and verified hashes. An [initial selected regression run](verification/b05-local-messages-2026-10-03/initial-regression-scan.json)
also found an error-message compatibility regression in request cleanup. The adapter now maps
verification/conflict failures to the existing local-message errors; the assertion was not
weakened. The [initial failure log](verification/b05-local-messages-2026-10-03/initial-request-cleanup.log)
and final passing result are both retained.

Existing legacy regression fixtures explicitly use the real adapter's unchanged web encoding
branch while preserving their original queue/platform setup. The new native suites execute
actual application/encryption/native ownership source, authenticated Node AES-GCM and simulated
SecureStore, AsyncStorage, files, locks and restarts. They are not physical iOS/Android acceptance.
Arbitrary independent native processes are not promised atomic compare-and-set; only existing
serialization, snapshots and injected interleavings are covered. Signed installation, OS key
protection, process death, native record limits, backup/restore/reinstall/transfer and real file
lifecycle remain T19. Earlier plaintext pages/backups and shared exports cannot be revoked by
this change. Add-only claim repair may conservatively retain a stale claim until reconciliation.

No backend/schema, environment files, dependencies, admin/MFA, live account, feature flags,
publication, commit/push, EAS Update or Expo tunnel activation changed. No real message was sent.

## B05 Media Upload Recovery Encryption, 3 October 2026

### Scope and Preserved Contracts

The previous delivery's 14 recorded source hashes and saved results were checked before editing.
The [final comparison](verification/b05-media-recovery-2026-10-03/previous-delivery-check.json)
still matches all 13 application/adapter/test sources; only the shared runner registry changed
to include this delivery's two media groups. The prior 107/107 local-message, 12/12 image-reference
and 21/21 regression evidence is retained. No previous application defect was reproduced here.
The [A02 media scope contract](kurdlove-media-recovery-scope-2026-09-27.md) remains delivered;
this is its bounded B05 encryption follow-up, not another ownership redesign.

- `mediaUploadRecovery.ts` now uses the existing AES-256-GCM/device-only SecureStore adapter
  on iOS/Android. It protects local recovery metadata for all eight supported media buckets,
  not the media files themselves. The exact project/account storage address is authenticated.
  Address/key metadata remains visible; this is not end-to-end encryption.
- Only a completely validated version-two queue at its proven project/account address is
  migrated. Migration preserves exact original JSON bytes, including unknown fields and
  original upload timestamps. Global version-one and foreign-address data remain unopened:
  no guessed owner, replay, migration or removal.
- Existing 100-item/schema/path limits remain. The decoded payload is bounded at 512,000
  UTF-16 code units; the encrypted envelope has its separately expanded bound. Oversized
  input is retained and rejected, not truncated. Migration can precede a later capacity or
  operation rejection without losing or changing the original payload.
- Same-runtime serialization, web locks, project/account checks and exact-byte comparisons
  remain. A migrated queue returns the new physical ciphertext snapshot, so the existing
  comparison before remote orphan cleanup still checks the actual persisted record.
- Missing, changed or unavailable keys and damaged ciphertext are not treated as empty data.
  Initial read failure cannot authorize uploads, metadata reads or deletion. Failed or lost
  write acknowledgement remains unresolved; retry uses the existing identity and timestamp,
  rather than silently starting another upload. Last-item removal leaves an encrypted empty
  envelope with confirmed bytes. Keys are not prematurely retired.
- Active uploads and uncertain report evidence remain protected by the existing policy.
  Only a positive report link retires private evidence tracking; missing report/asset metadata
  does not authorize client deletion of report evidence. The non-report orphan policy and
  server lifetime rules are unchanged.
- An already-confirmed publication is not rolled back because encrypted local cleanup fails.
  If a key fails only after a remote orphan deletion already succeeded, that deletion cannot
  be undone: encrypted tracking remains unresolved, and a later retry retains the same path.
  This is not an atomic transaction spanning device and server.
- Web still uses JSON and its existing lock/error contract, without native key APIs. No
  browser-at-rest encryption, UI redesign, permission change or new network transport is added.

### Media Recovery Verification

- [141/141 actual-source encryption checks](verification/b05-media-recovery-2026-10-03/results.json)
  cover both native branches, all eight bucket types, exact migration/restart, key/crypto
  interruptions, lost acknowledgement, key loss/replacement, tampered/truncated ciphertext,
  copied-key address transplant, sign-out/account roundtrips, project changes, concurrent
  replacement, Sorani/ciphertext size boundaries, capacity, report retention, active uploads,
  metadata failure, stale cleanup snapshots and post-publication cleanup uncertainty.
- [12/12 affected regression groups](verification/b05-media-recovery-2026-10-03/regression-scan.json)
  pass, including the 141 new cases and the existing 41 media-scope checks, media contracts,
  verification/profile recovery, publication-account, story/composer/event/service uploads,
  report evidence, report submission and profile image lifecycle. Logs are preserved beside
  the aggregate. This is a targeted selection, not a repeated whole-app scan.
- [TypeScript, scoped lint, runner-policy and source-secret checks](verification/b05-media-recovery-2026-10-03/checks.json)
  pass. [Local iOS/Android Hermes and web exports](verification/b05-media-recovery-2026-10-03/exports.json)
  pass with network, test-auth/QA overrides and Sentry upload disabled. The existing Sentry
  organization/project warning remains C05. [Source/test hashes](verification/b05-media-recovery-2026-10-03/sources.json)
  identify this bounded delivery, not an entire release candidate.

The [initial regression aggregate](verification/b05-media-recovery-2026-10-03/initial-regression-scan.json)
passed 11 groups but the report-submit harness stopped because its extracted screen callback
had no `evidenceImages` dependency. Its [original log](verification/b05-media-recovery-2026-10-03/initial-report-submission.log)
is retained. The fixture now supplies the actual picked-image draft owner, the current evidence
state setter and the local-error type boundary. Existing assertions remain; success clearing,
failed-submit evidence retention and invalid-image failure assertions were added. All 16 report
cases and the final 12-group rerun pass. No report-screen application change was needed.

Legacy media fixtures explicitly use the real adapter's web encoding branch while keeping their
original queue/platform setup. New native tests execute actual source with real Node AES-GCM,
simulated SecureStore/AsyncStorage, storage transport, database reads, account events and restarts.
They do not prove physical Keychain/Keystore, native capacity, abrupt process death, signed
installation, backup/restore/reinstall/transfer or arbitrary independent-process atomic writes.
Those remain T19. Prior plaintext disk pages/backups are not revoked; unopened queues have not
all been migrated. The shared encryption/cover-reference implementation is unchanged here.

No backend/schema, admin/MFA, environment file, dependency, feature flag, live account, real
upload/deletion/report, commit/push, EAS Update, tunnel activation or publication was changed.

## B05 Story Journal Encryption, 4 October 2026

### Double-Check and Scope

All eight recorded media-delivery source hashes matched before editing; its 141/141 checks,
12/12 regression groups, checks and three platform exports were reviewed as saved evidence.
The [final comparison](verification/b05-story-journal-2026-10-04/previous-delivery-check.json)
still matches seven sources; only the shared test registry changed to include this delivery.
The media queue and shared encryption/cover-reference adapter were not changed or reopened.
This is the next already-registered B05 store, not a new full scan or plan.

### Story Journal Contract

- New `storyPublicationJournal.ts` payloads use the existing AES-256-GCM/device-only key
  adapter on iOS/Android. Exact project, owner and request storage addresses authenticate
  the payload. Request/asset identity, version and original creation time survive restart.
  Storage addresses and account-deletion markers remain plaintext metadata. No photo file,
  remote story, browser store or end-to-end channel is encrypted by this change.
- Valid version-one and version-two legacy records are lazily protected at the same address
  during listing, retaining an existing attempt or requiring it before publication. Migration
  preserves exact validated JSON bytes, including additional non-reserved fields and Sorani
  text; returned records still use the existing minimal schema. Conflicting versions/assets
  are rejected before migration. Unknown/foreign addresses are not opened or assigned owners.
- Payloads have a 512,000 UTF-16-code-unit decoded bound and a separately expanded ciphertext
  bound. Oversized plaintext stays unresolved rather than being silently truncated/migrated.
  This is an application limit, not physical-device storage-capacity proof.
- Key loss, unavailable keys, failed authentication and damaged encrypted envelopes reject
  access. They do not become empty journals or digest-only permission to discard a possibly
  recoverable record. No new upload/publication is authorized from an unreadable attempt.
- The existing explicit malformed-entry removal contract remains for malformed plaintext or
  successfully authenticated but invalid payloads. Consent binds to a digest of the physical
  stored bytes and address. Removal revalidates decryption/schema and checks those exact bytes;
  a repaired record, changed ciphertext or newly unavailable key invalidates the old consent.
  Normal record removal also rechecks the stored snapshot after asynchronous decryption.
- Existing project/owner serialization and account-deletion decisions remain. Project identity
  and deletion markers are checked around new asynchronous crypto work. A deletion during
  migration blocks its result. A late independent-runtime write behind a durable deletion
  marker stays inaccessible and is erased by existing retry maintenance, not revived.
- Confirmed account deletion can erase its exact owned journal keys even when encryption keys
  are unavailable, while preserving unknown keys and foreign owners. This is distinct from
  ordinary unreadable-entry disposal. Keys are not retired prematurely; marker/key retention
  remains coordinated with the existing deletion contracts.
- Lost write acknowledgement remains unresolved. Retry keeps the original request and creation
  time. A confirmed remote publication is not rolled back when local encrypted cleanup fails.
  Recovery keeps the existing 24-hour window, explicit resume confirmation and server checks;
  this store does not independently add an auth session or bypass its callers' account guards.
- Web retains JSON and existing behavior without native key calls. Listing can migrate earlier
  valid entries before a later entry fails; it is not an atomic whole-journal transaction.

### Story Verification and Limits

- [119/119 new encryption checks](verification/b05-story-journal-2026-10-04/results.json)
  cover both native adapter branches, versions, exact migration/restart, each key/crypto
  interruption, lost acknowledgements, ciphertext/key damage, copied-key address transplant,
  malformed-entry consent, large Sorani payloads, stale snapshots, project departure, deletion
  during encryption, late writes behind markers and explicit cleanup failure. Actual upload
  and publication sources are exercised through file/metadata/story acknowledgement loss,
  account departure and key loss after confirmed publication.
- [11/11 affected regression groups](verification/b05-story-journal-2026-10-04/regression-scan.json)
  pass: new encryption, marker help, media contract, cleanup status, auth mutation, publication
  account, direct-story recovery, journal, upload recovery, account deletion and image ownership.
  Existing 59 journal, 31 account-deletion and 38 upload-recovery cases remain passing. Group
  logs are retained beside the aggregate; no existing assertions were weakened.
- [TypeScript, scoped lint, runner-policy and source-secret checks](verification/b05-story-journal-2026-10-04/checks.json)
  pass. [Local iOS/Android Hermes and web exports](verification/b05-story-journal-2026-10-04/exports.json)
  pass with network, test-auth/QA overrides and Sentry upload disabled. The existing Sentry
  organization/project warning remains C05. [Source identities](verification/b05-story-journal-2026-10-04/sources.json)
  identify this bounded delivery, not an entire frozen release candidate.

The [initial 117/119 result](verification/b05-story-journal-2026-10-04/initial-results.json)
had two invalid test expectations: after a lost journal acknowledgement before any upload,
full restart cannot recover a photo URI that was never persisted or uploaded. The corrected
test asserts that cold restart requests the photo again without remote writes, then verifies
that a warm retry retaining the original photo uploads once with the original identity/time.
No product behavior or privacy contract was loosened; final 119/119 and regression runs use
unchanged application source. The initial test/source identities remain in the saved result.

Legacy fixtures use the real adapter's web branch explicitly. The new native suite executes
actual application and encryption source with authenticated Node AES-GCM and simulated
SecureStore, AsyncStorage, account state, transport and restarts. It is not real iOS/Android
Keychain/Keystore, signed installation, physical process death, OS backup/reinstall/transfer,
native-size acceptance or proof of arbitrary independent-process atomic compare-and-set.
Those remain T19. Old plaintext pages/backups are not revoked; unopened records are not all
migrated. Native key retention is unchanged and can outlive a removed journal payload.

No backend/schema, dependencies, environment files, admin/MFA, feature flags, live accounts,
real uploads/stories/deletions, commit/push, EAS Update, tunnel activation or publication changed.

The story delivery's next store, `verificationAttempt.ts`, is covered below. Its older remainder
is superseded by the current remainder at the end of this report, not a second work queue.

## B05 Verification Attempt Encryption, 4 October 2026

### Double-Check and Scope

The previous story delivery's nine source identities matched before editing. Its saved 119/119
checks, 11/11 regression groups, quality checks and exports were reviewed, not repeated as a new
story scan. The [final comparison](verification/b05-verification-attempt-2026-10-04/previous-delivery-check.json)
matches eight sources and all four bundle identities; only the test registry changed to add this
delivery. No story code or shared encryption adapter was reopened or changed.

### Verification Attempt Contract

- New project/account-bound v2 verification attempts use the existing AES-256-GCM/device-only
  SecureStore adapter on iOS/Android. The full storage address authenticates the payload.
  Request ID, media-asset ID, owner, project and legacy cleanup obligation survive restart.
  Storage addresses and durable account-deletion markers remain plaintext metadata. This does
  not encrypt the selfie file or change remote verification, authentication or admin behavior.
- Valid scoped v2 plaintext is protected lazily at the same address. Exact validated JSON bytes,
  including unknown fields and Sorani text, are preserved. Invalid or oversized records stay
  unresolved, without truncation or replacement IDs. Decoded data is bounded at 512,000 UTF-16
  code units with the adapter's expanded ciphertext bound; this is not native capacity proof.
- Projectless v1 data still requires the existing positive server-evidence resolver. Successful
  proof writes the encrypted v2 identity with `legacy: true`; the old global plaintext record is
  deliberately retained until completion. This follows the existing minimal-schema conversion,
  not exact-byte conversion of v1 unknown fields. False, missing or failed proof never migrates
  or allocates replacement IDs. The old bytes are checked again after asynchronous encryption.
  A late global legacy record also prevents a fresh attempt from bypassing the proof requirement.
- Key loss, unavailable keys, authentication failure and damaged encrypted envelopes produce
  the existing retryable recovery failure. They do not become empty storage or the separate
  malformed-record help state. Successfully authenticated but invalid payloads still use the
  existing schema-error classification. Sensitive key/provider details do not reach the UI.
- Writes authenticate the candidate before replacing plaintext, verify the stored result and
  retain unresolved lost-acknowledgement behavior. Retrying persisted ciphertext keeps the same
  identity. Snapshot and deletion-marker checks surround asynchronous crypto work. Ordinary
  completion validates without migrating, and rechecks the scoped snapshot before removal.
  A changed scoped record is preserved even if an earlier matching global record was removed.
- Confirmed account deletion retires the scope immediately and persists its marker outside the
  queue, so a stalled legacy resolver cannot delay retirement. Owned ciphertext can be erased
  without its key. However, unavailable decryption cannot prove ownership of a projectless old
  record: that old record is retained, not reported as erased. Available matching scoped legacy
  proof still permits its existing cleanup. Other owners/projects and unknown global data remain.
- A late independent-runtime write behind a deletion marker stays inaccessible and is removed
  by retry maintenance. This is not an atomic cross-process storage transaction. Keys/markers
  are not retired prematurely. Caller auth guards remain responsible for session changes; the
  journal's project remains captured at module initialization, as before.
- Confirmed remote submission is not rolled back or duplicated when local encrypted cleanup
  fails. Existing request/asset/object reconciliation remains unchanged. Web retains JSON and
  does not call native key APIs; it receives the same schema-size/snapshot validation boundary.

### Verification Evidence and Limits

- [147/147 encryption checks](verification/b05-verification-attempt-2026-10-04/results.json)
  pass across both native adapter branches plus web. Cases cover creation, exact migration,
  restart, concurrency, all key/crypto interruptions, post-commit key loss, lost acknowledgements,
  copied ciphertext/key address attacks, malformed payloads, size bounds, late legacy changes,
  proven/unproven v1, stale cleanup, immediate retirement, late writes and deletion retry.
  Actual verification flow source is exercised through object/asset/request/status interruption,
  legacy proof, key loss after confirmed submission and account departure during encryption.
- [8/8 affected regression groups](verification/b05-verification-attempt-2026-10-04/regression-scan.json)
  pass: encryption, existing verification recovery/project/account-deletion, media contract,
  local-cleanup status, auth mutation and account-deletion receipt. Logs are preserved beside
  the aggregate. Existing assertions remain; fixtures explicitly execute the adapter's web branch.
- [TypeScript, scoped lint, runner-policy, secrets and plan checks](verification/b05-verification-attempt-2026-10-04/checks.json)
  and [local iOS/Android Hermes plus web exports](verification/b05-verification-attempt-2026-10-04/exports.json)
  pass. Exports disable network, test-auth/QA overrides and Sentry upload. The existing Sentry
  organization/project warning remains C05. [Source identities](verification/b05-verification-attempt-2026-10-04/sources.json)
  bind this bounded delivery, not the entire release candidate.

The [initial existing-project regression](verification/b05-verification-attempt-2026-10-04/initial-project-results.json)
passed 38/72: all 34 failures were the same newly introduced fixture variable-shadowing error
(`storage` accessed before initialization). Renaming that local fixture variable corrected it.
No product assertion or recovery contract was weakened. The first native suite passed 137/137;
ten extra cleanup/interruption cases also passed, giving the final 147/147.

These tests use actual app/encryption source, authenticated Node AES-GCM, and simulated OS
storage, account events, transport and restarts. They do not prove real Keychain/Keystore,
signed native installation, locked-device access, physical capacity, abrupt process death,
backup/restore/reinstall/transfer or arbitrary independent-process compare-and-set. Those
remain T19. Unopened plaintext and unproven projectless v1 data are not all migrated; prior disk
pages/backups are not revoked. No new UI or physical-device acceptance is claimed.

No backend/schema, dependencies, environment files, admin/MFA, feature flags, live accounts,
real uploads/verifications/deletions, commit/push, EAS Update, tunnel activation or publication changed.

### Subsequent Profile Follow-Up

The device-local profile boundary identified above is delivered below. Existing verification
attempt evidence remains valid within its stated limits; no verification contract was reopened.

## B05 Local Profile Encryption, 4 October 2026

### Double-Check and Scope

The previous verification-attempt delivery's nine source identities matched before editing.
Its saved 147/147 checks, 8/8 regression groups, quality checks and export identities were
reviewed, not repeated as a new scan. The [final comparison](verification/b05-local-profiles-2026-10-04/previous-delivery-check.json)
matches eight sources and all four bundles; only the registry changed to add this delivery's
test stage. Shared encryption and verification-attempt source were not modified.

`localCurrentUser` and `localProfiles` belong to existing local/demo mode. Live AppData queries
do not consume them as account profiles or fallbacks. Existing AppAccess enters local mode
through its browser E2E fixture gate, not a newly enabled native demo mode. The global device
keys have no proven live account/project provenance, so this change does not invent one.
`localProfiles` remains read-only at the application API boundary.

The old readers treated malformed persisted data as a fallback profile or empty collection,
and filtered invalid collection entries. Their writers could subsequently replace unreadable
data. The new boundary preserves these records and reports the existing translated profile
load failure instead. This finding came from the old source and is covered by new negative
tests; no pre-fix failing execution baseline is claimed.

### Local Profile Contract

- Both existing device-local addresses use the existing AES-256-GCM/device-only SecureStore
  adapter on iOS/Android. The address authenticates the envelope; copying ciphertext and its
  key to the other profile address does not authenticate. Web remains JSON without native key
  calls, but gets the same validation, caller-guard and snapshot protections.
- Valid plaintext migrates lazily at the same address, preserving exact decoded JSON bytes,
  unknown properties and Sorani text. Existing profile defaults and QA text normalization are
  view behavior only and do not rewrite the migration payload. Missing legacy optional fields
  retain their existing defaults; malformed known fields and any invalid collection item fail
  the entire read without dropping data or reporting an empty collection.
- Decoded current-profile data is bounded at 512,000 UTF-16 code units; collection data at
  2,000,000, with the adapter's expanded ciphertext bound. Oversized data is retained, not
  truncated. These are application bounds, not a native memory/capacity benchmark.
- Current-profile writes snapshot their input before awaiting, authenticate/validate existing
  data first, and reject replacement by a different local profile ID. A genuinely absent key
  still gives the established incomplete hidden fallback and permits explicit creation. Key
  loss, damaged ciphertext or invalid existing content never becomes permission to overwrite.
- One queue per store and physical snapshots around asynchronous crypto prevent cooperating
  in-runtime migrations/writes from racing. AppData's two local reads and optimistic mutation,
  plus the editor's existing two local save paths, pass their current account/mode/revision
  guards into storage. Departed callers cannot commit after a detected identity change.
  This is not a cross-process atomic compare-and-set or new ownership claim for global data.
- Failed acknowledgements remain failures even if ciphertext reached disk. Callers retain their
  established retry/edit behavior and do not navigate as though an uncertain save succeeded.
  Existing native managed-image claims use the validated plaintext reference source; profile
  photos are not prematurely collected merely because their referring record is encrypted.
- No new deletion/reset/retirement API is added. Keys are not erased while data may depend on
  them. The local stores are not silently enrolled into live account deletion or server sync.

### Evidence and Limits

- [127/127 new checks](verification/b05-local-profiles-2026-10-04/results.json) pass across both
  native adapter branches and web: exact migration/restart, all key/crypto interruption points,
  damaged data, size bounds, copied addresses, queued and late writes, caller departure,
  synchronous snapshots, QA normalization, actual editor callbacks and native image claims.
- [8/8 affected regression groups](verification/b05-local-profiles-2026-10-04/regression-scan.json)
  pass: encryption, edit-profile safety, auth mutation, account isolation, profile-form image
  ownership, profile image lifecycle, form image ownership and local preference storage.
  Two existing image-ownership fixtures now explicitly load the actual web encryption branch;
  their assertions, including uncertain saved-photo behavior, were not weakened.
- [TypeScript, runner-policy, secrets and plan checks](verification/b05-local-profiles-2026-10-04/checks.json)
  pass. Strict scoped lint is **not clean**: three pre-existing `profiles` dependency warnings
  remain in AppDataContext under B06. The [source comparison](verification/b05-local-profiles-2026-10-04/lint-comparison.json)
  reverses only this delivery's three callback edits in memory and confirms identical messages;
  all four other edited app files have zero errors/warnings. The [initial check](verification/b05-local-profiles-2026-10-04/initial-checks.json)
  is retained. An initial lint-comparison invocation from repository root had resolver errors;
  running with the Expo working directory corrected the harness, without product changes.
- [Local iOS/Android Hermes and web exports](verification/b05-local-profiles-2026-10-04/exports.json)
  pass with network, test-auth/QA overrides and Sentry upload disabled. Existing Sentry project/
  organization configuration remains C05. [Source identities](verification/b05-local-profiles-2026-10-04/sources.json)
  bind this bounded delivery, not a signed release or a complete codebase freeze.

These tests execute actual app/encryption source with authenticated Node AES-GCM and simulated
OS storage, restarts and account events. They do not prove physical Keychain/Keystore, capacity,
locked-device access, abrupt process death, backup/restore/reinstall/transfer or independent
native-process races. Unopened plaintext has not all migrated, and old disk pages/backups are
not revoked. Physical acceptance remains T19; no visual/native UI acceptance is claimed here.

No backend/schema, dependencies, environment files, admin/MFA, feature flags, live accounts,
real uploads/deletions, commit/push, EAS Update, tunnel activation or publication changed.

### Subsequent Preference Follow-Up

The local preference boundary identified above is delivered below. Profile protection and its
evidence remain valid within the stated limits; no profile implementation was reopened.

## B05 Local Preferences Encryption, 4 October 2026

### Scope and Reproduced Finding

All twelve previous profile-delivery source identities matched before editing. Its saved
127/127 checks, 8/8 regression groups and quality evidence were retained, not run as another
full scan. The [final comparison](verification/b05-local-preferences-2026-10-04/previous-delivery-check.json)
matches eleven sources and all four bundles; only the test registry changed for this stage.
The earlier three AppDataContext dependency warnings remain B06, not silently marked resolved.

The existing `localPreferences` store is one device-local collection with per-user rows. Its
consumers use the local branch of their live/local choice, not a replacement for server settings.
There is no project provenance in its global key, and no new provenance is asserted here.
Live preferences, caller signatures, screens and existing account-switch guards are unchanged.

The migration review reproduced one validation defect in two fields: string coercion accepted
`profileVisibility: ["none"]` and `messagePermission: ["nobody"]`, while view normalization
then returned the more permissive defaults. The [122/126 pre-fix execution](verification/b05-local-preferences-2026-10-04/enum-baseline-results.json)
records the same defect for both native branches. These fields now require actual allowed
strings; malformed stored values fail validation and remain untouched, and malformed patches
fail before persistence. This reopens only that exact local validation boundary, not all settings.

### Persistence Contract

- Native reads/writes use the existing AES-256-GCM adapter and device-only SecureStore key.
  The unchanged storage address is authenticated. Plaintext migration validates every owner
  and row first, then preserves exact JSON bytes, single-row/array shape, unknown fields, row
  order, false privacy values and Sorani text. Language normalization stays a view concern
  until an explicit patch changes it. Only genuinely absent data gives unpersisted defaults.
- The existing collection-wide write queue now also serializes reads because a read can
  migrate plaintext. Reads validate the stored snapshot after decryption; writes recheck it
  around crypto and verify the result. Detected external changes abort without overwriting.
  This is same-runtime coordination plus snapshot checks, not cross-process atomicity.
- Patches/full saves retain their pre-await input snapshot, original user ID, nested map merge,
  unknown properties and unrelated users. An operation already started for local user A may
  still finish for A after a UI departure; it never adopts B. Existing settings-screen guards
  suppress stale success/cache/rollback updates. No new session-cancellation policy is claimed.
- Missing/wrong/unavailable keys, damaged ciphertext and invalid collections do not become
  empty storage or permission to reset. Failed write acknowledgements remain failures even
  when bytes reached disk; an explicit retry reads the persisted authority. No automatic
  rollback, identity replacement, key retirement, account cleanup or data deletion is added.
- Decoded data is bounded at 2,000,000 UTF-16 code units with the adapter's expanded envelope
  limit. Oversized existing or submitted data is not truncated or substituted. Web keeps JSON
  and never invokes native keys, while sharing validation and snapshot protection.

### Evidence and Limits

- [129/129 checks](verification/b05-local-preferences-2026-10-04/results.json) pass: both native
  branches, web, exact migration/restart, key/crypto failures, malformed data, other users,
  nested fields, uncertain writes, concurrent replacement, copied addresses, size boundaries,
  mutable queued inputs and actual settings-save callbacks for success/failure/departure.
- [7/7 regression groups](verification/b05-local-preferences-2026-10-04/regression-scan.json)
  pass: encryption, existing preference storage, settings-account safety, edit-profile safety,
  report draft safety, swipe actions and account isolation. Existing preference assertions are
  unchanged; their fixture now explicitly executes the shared adapter's web branch.
- [TypeScript, scoped lint, runner-policy, source-secret and plan checks](verification/b05-local-preferences-2026-10-04/checks.json)
  pass. This is scoped lint for the changed store, not a claim that B06's other warnings vanished.
  [iOS/Android Hermes and web exports](verification/b05-local-preferences-2026-10-04/exports.json)
  pass offline with test-auth/QA overrides and Sentry upload disabled. The existing Sentry
  configuration warning remains C05. [Source identities](verification/b05-local-preferences-2026-10-04/sources.json)
  and [final consistency check](verification/b05-local-preferences-2026-10-04/final-check.json)
  bind this delivery, not the entire release candidate.

The [first 112/116 result](verification/b05-local-preferences-2026-10-04/initial-results.json)
had four test-harness comparisons between arrays from different isolated JavaScript realms.
Converting those returned arrays into the test realm fixed the comparisons without changing
product code or expected data. The separate enum baseline above is a real product finding.

Tests execute actual source with authenticated Node AES-GCM but simulated OS storage/restarts.
Real Keychain/Keystore, locked-device access, native capacity, abrupt process termination and
backup/restore/reinstall/transfer remain T19. Unopened plaintext and old backups are not all
migrated/revoked. No physical UI, live authorization or new account-deletion acceptance is claimed.
No backend/schema, dependency, environment file, admin/MFA, feature flag, live data, publication,
commit/push, OTA or tunnel change was made.

### Current B05 Remainder

The review's two local-profile integration findings are fixed. The follow-ups below protect
`localDatingActions`, `localFollows`, `localSaved`, `localModeration` and `localNotifications`,
with their existing owner/legacy and saved-target boundaries retained. The three event stores
(`localEvents`, `localRsvps`, `localEventVisibilityState`) and the six feed modules are now
encrypted and verified as described below. This includes both posts and story payloads in
`localFeed`. The two question/answer modules are also delivered, including recoverable owned
question deletion. The four service/membership modules are now delivered as well, with the
existing live/local authority boundary preserved. All 15 named modules in this remainder
inventory are delivered. Private iOS event-file backup exclusion is now implemented and locally
checked below; native compilation/Apple resource-attribute execution and physical T19 are still
unverified. The next independent code item is the registered B06 dependency-warning remainder.
The already encrypted recovery journals are not new tasks.

Do not rebuild delivered registration/onboarding, message, media queue, story journal,
verification attempt, local profiles/preferences/social activity/moderation/notifications/events/feed/questions/services/membership, auth or push protection. Private event-file
iOS backup acceptance and physical T19 remain open. B05, Part 1 and M1 are not complete.
`PLAN.md` remains the only execution plan.

## B05 Local Storage Review, 4 October 2026

Historical review-time evidence follows. The subsequent fix section below supersedes its open
status; use the new registered commit check for the current callback/dependency contract.

This is the owner's requested review of the two most recent local-profile/preferences
deliveries, not a new full scan or a product implementation. The [reproduction results and
source identities](verification/b05-local-storage-review-2026-10-04/results.json) identify two
open defects, reproduced in both simulated native branches. The four failing scenarios are
two distinct defects, not four separate bugs. [The executable probe](verification/b05-local-storage-review-2026-10-04/reproduce.cjs)
uses the actual AppData callback, local profile store, encryption adapter and native cover
queue; OS persistence and AES-GCM bindings are simulated. It exits unsuccessfully while these
behavioral expectations fail. No physical mobile or live-user acceptance is implied.

### Reproduced Findings

1. **P2: overlapping local optimistic saves can restore an unpersisted profile.** AppData
   takes the second mutation's rollback `baseUser` from the first mutation's optimistic cache.
   Passing the new revision guard to local storage cancels the first save when the second
   starts. If the second save then fails, both writes reject and storage retains the original
   profile, but the cache/override is restored to the first, never-saved edit. The controlled
   comparison removes only the newly added local save guard argument in memory: the first
   write completes and cache/storage remain consistent. This reopens AppData's local rollback
   integration, not the encryption primitive or live profile API. Recovery must use confirmed
   persisted state, preserve account guards and avoid presenting an optimistic base as saved.
2. **P2: a canceled profile write can still commit after waiting for the native cover lock.**
   `createLocalProfileStore` supplies its guard/snapshot check to `writeDraftRecord`, which
   checks it before `setItemWithCoverSource`. That native wrapper then waits on its own queue
   and shared cover lifecycle lock without carrying the guard to the actual write. Holding
   that lock, starting a profile save, revoking the guard after dispatch, then releasing the
   lock writes the canceled data. The store's post-write guard rejects only after persistence.
   This is a deterministic same-runtime wait, not the previously disclaimed cross-process
   compare-and-set limit or a lost storage acknowledgement. Recheck cancellation and expected
   state inside the native mutation lock before changing claims/data; retain post-write checks
   for failures that really occur after dispatch to OS storage. The affected profile caller
   is local/demo mode, not evidence of a live authorization bypass.

The previous profile contract's general statement that departed callers cannot commit is
therefore not established for the native-lock wait. Its earlier departure tests cover the
crypto phase, and its queued-write tests do not execute AppData's overlapping rollback case.
Only those two integration claims are reopened. No new preference-store defect was reproduced;
the existing preference contract explicitly permits a captured owner's save after UI departure.

### Checks and Scope

- [10/10 existing affected test groups](verification/b05-local-storage-review-2026-10-04/regression-scan.json)
  pass again, including 127/127 profile and 129/129 preference encryption tests. The associated
  ten logs are retained alongside this report. Passing them does not override the new findings.
- All twelve profile-delivery identities were compared: eleven match, and the test registry
  differs only as already recorded by the subsequent preference delivery. All eight preference
  identities match. In particular, all reviewed application source is unchanged from those
  deliveries. Prior type/lint/export evidence remains historical; it was not rerun or claimed
  as a new release build. The three existing AppData lint warnings remain B06.
- Product code, backend, admin/MFA, environment files, dependencies, feature flags and live
  data are unchanged. Nothing was committed, pushed or published. Only the reproduction,
  evidence and existing plan/contract status were added or updated.
- Both defects are still open under B05 and precede the next local social-store group.
  Existing completed work is retained. Physical T19 and the wider B05/Part 1/M1 remainder
  remain open; this review does not create a second plan or expand the locked task IDs.

## B05 Local Profile Commit Fixes, 4 October 2026

The owner requested correction of exactly the two findings above. Both are now fixed within
their reproduced same-runtime boundaries. This does not reopen all profile/settings work or
claim a new live-profile authorization rule.

### Behavior After Correction

- After a failed local AppData save, read the persisted profile using the existing account,
  revision and cached-owner guard. Restore that confirmed profile only while the same caller
  remains current. A canceled optimistic predecessor is no longer a rollback authority. A
  lost acknowledgement can recover what actually reached disk without another blind write.
- If recovery is unreadable or returns a different local ID, clear the optimistic override
  and reset only the exact local-current-user query. The ordinary query's loading/error
  behavior applies; do not turn an unconfirmed optimistic object into saved state. Recovery
  cannot overwrite a newer edit or another account. The live mutation branch is unchanged.
- The cover writer accepts an optional pre-write guard. On native it runs inside the existing
  mutation/cover lifecycle lock, after queue waits and before changing cover claims or storage.
  The encryption adapter passes a fresh expected-byte comparison and the caller's guard.
  A guard rejection before write approval is not reconciled as a successful lost acknowledgement,
  including an equal-value web write. Existing callers without a guard keep their signatures.
- AES format, keys, associated data, plaintext migration, owner/project identities and existing
  uncertain-write handling are preserved. Guards remain read-only state checks; no guard starts
  another cover mutation while holding that lock. An operation already dispatched to OS storage
  is not promised to be reversible, and this is still not cross-process atomic compare-and-set.

### Verification

- [32/32 targeted checks](verification/b05-local-profile-commit-2026-10-04/results.json) pass
  for the actual callback/store code: overlapping edits, failed second writes, lost acknowledgements,
  unreadable recovery, account/newer-edit departure, wrong local identity, native-lock cancellation
  for writes/migration, changed snapshots and managed-cover retention. One check uses the actual
  installed QueryClient/QueryObserver to prove that failed recovery clears optimistic data,
  reaches an error state on read failure and leaves unrelated queries intact.
- [25/25 affected regression groups](verification/b05-local-profile-commit-2026-10-04/regression-scan.json)
  pass, covering all encrypted draft/recovery families and relevant account, editor, preferences
  and cover ownership paths. This run included the first 31 commit checks; the final 32-check
  execution above adds actual-query verification with unchanged application code. It is an
  explicit local selection, not the repository's full scan or a production request.
- [TypeScript, runner-policy and active-source secret checks](verification/b05-local-profile-commit-2026-10-04/checks.json)
  pass. Scoped lint has no errors/new warnings; the same three AppData `profiles` dependency
  warnings remain B06, with line-number-only shifts ignored in the saved comparison. Strict
  zero-warning lint is not claimed. [Offline iOS/Android/web exports](verification/b05-local-profile-commit-2026-10-04/exports.json)
  pass with E2E auth, launch QA and Sentry upload disabled. Existing Sentry configuration is C05.
- [Source identities](verification/b05-local-profile-commit-2026-10-04/sources.json) and
  [final consistency check](verification/b05-local-profile-commit-2026-10-04/final-check.json)
  bind these four app files, the new regression script and registry, not the entire release.

### Preserved Diagnostics and Limits

The expanded [pre-fix baseline](verification/b05-local-profile-commit-2026-10-04/baseline.json)
passed 6/31 scenarios, not 6/31 unrelated features. The remaining scenarios exercise the two
review boundaries and their recovery requirements, not 25 newly discovered independent bugs.
The [initial baseline](verification/b05-local-profile-commit-2026-10-04/initial-baseline.json)
also had fixture timing problems: taking the cover lock before candidate authentication blocked
the test's own setup when a managed photo was present. The corrected probe takes the actual lock
immediately before native dispatch. Missing pre-fix recovery is now asserted directly instead
of awaiting a callback that does not exist in the old implementation.

The extra actual-query fixture's [first 31/32 result](verification/b05-local-profile-commit-2026-10-04/query-fixture-first-results.json)
used zero cache lifetime, which independently collected its unobserved control query. Keeping
that fixture query alive and clearing the client after the test corrects the setup without
changing production behavior or weakening the expected isolation. The [initial quality run](verification/b05-local-profile-commit-2026-10-04/initial-checks.json)
ran the lint resolver from the repository root; the final run uses the Expo process directory.
These harness problems and prior negative evidence are retained rather than counted as new app bugs.

No new UI layout/text, dependency, backend/schema, admin/MFA, environment file, feature flag or
live data was changed. Nothing was committed, pushed, sent as an EAS Update or published.
OS storage, keys and cancellation remain simulated in these local tests; exports are not signed
device installs. Physical Keychain/Keystore, process death and backup/restore remain T19.
Both reproduced integration defects are closed; B05, Part 1 and M1 are not complete. The next
existing inventory group at that delivery was `localDatingActions`, `localFollows`, and `localSaved`;
the following delivery supersedes that remainder.

## B05 Local Social Encryption, 4 October 2026

This is the next locked B05 inventory group, not another full scan. The three device-local
collections for dating actions, follows and saved items now use the existing authenticated
encryption adapter on iOS/Android. The backend, admin, UI and live social APIs are unchanged.

### Contract and Fixes

- The same three storage addresses and per-row owner IDs are retained. Native persistence uses
  the existing AES-256-GCM envelope, address-bound authentication and device-only SecureStore
  key policy. Web continues to store JSON and makes no native key-provider calls.
- A small shared collection adapter serializes reads, migrations and mutations separately for
  each address. It validates the entire collection before migration or mutation, checks the
  original stored snapshot before writing, and uses the delivered native-lock recheck. There
  is a 2,000,000 UTF-16-code-unit bound per decoded collection.
- Valid legacy JSON is migrated with exact original text, whitespace, unknown fields and
  Unicode intact. Invalid shapes, duplicate identities, bad dates/IDs, tampered ciphertext,
  unavailable keys or missing keys cause an error; none become an empty collection that can
  be blindly overwritten. Unopened records are not proactively migrated.
- The [pre-fix baseline](verification/b05-local-social-2026-10-04/baseline.json) reproduced
  silent invalid-row loss and concurrent-owner overwrite in both dating and follow stores:
  0/4 scenarios passed. These are two defect patterns across two stores, not four unrelated
  newly discovered features. Complete validation and per-address queues fix these boundaries.
- Dating/follow updates preserve unknown metadata on an existing row. Repeating a desired
  state keeps its identity/timestamp and does not toggle or rewrite it. Remove/clear touches
  only the captured owner/target; all other owners remain intact.
- Saved-item aliases, stable IDs, hidden-QA filtering, existing unknown metadata and unowned
  legacy rows remain supported. An unowned row is not assigned to the requesting account.
  The read abort signal is checked before work and again at the native write boundary, so a
  canceled migration waiting on that lock does not replace its plaintext source.
- Storage rejection after an actual commit remains uncertain, not falsely successful or
  rolled back. Retrying the same desired state reads the persisted result without duplicate
  rows or changed intent. A failed operation does not poison the queue. Shared encrypted
  cover-reference handling retains a managed image found in historical unknown metadata.

The collections remain device-local data, not newly proven live-account/project provenance.
Encryption protects stored content, not authorization between active app users. Existing
callers capture their owner and suppress stale UI updates; a dispatched write is not canceled
merely because the screen leaves. No new cross-process or browser-tab atomicity is claimed.
The queue and native lifecycle lock apply within this runtime; snapshot checks detect observed
replacement but are not an OS-level compare-and-swap transaction.

### Verification

- [324/324 focused cases](verification/b05-local-social-2026-10-04/results.json): actual store
  and encryption source, authenticated Node AES-GCM, simulated iOS/Android/web storage and
  restarts; invalid data, key-provider failures, failed/lost acknowledgements, concurrency,
  snapshots, owner separation, idempotency, aliases, size bounds and exact migration. Native
  integration cases use the actual cover lock/storage code for queued replacement/cancellation
  and managed-image retention.
- [11/11 affected regression groups](verification/b05-local-social-2026-10-04/regression-scan.json)
  pass: the new suite, existing saved-item/hook behavior, swipe/follow actions, social profiles,
  list pagination, account isolation, encryption/cover integration, prior profile-commit fixes
  and preferences encryption. The saved-item fixture now loads the actual shared store and
  web encryption adapter; its existing assertions are unchanged. 241 other groups were not
  rerun. This is targeted regression evidence, not a fresh full repository scan.
- [TypeScript, changed-file lint, runner-policy and active-source secret checks](verification/b05-local-social-2026-10-04/checks.json)
  pass. The four edited application files have no lint warnings. AppData is unchanged; its
  three previously documented warnings remain B06 and are not closed by this scoped check.
- [Offline iOS/Android/web exports](verification/b05-local-social-2026-10-04/exports.json)
  pass with E2E auth, launch QA and Sentry upload disabled. These are local bundles, not
  signed installations. Existing Sentry configuration remains C05.
- [Source identities](verification/b05-local-social-2026-10-04/sources.json) and the
  [final consistency check](verification/b05-local-social-2026-10-04/final-check.json) bind the
  delivered code, fixture, test and selected regression evidence. The initial 301-case pass
  was extended with 23 idempotency/native-lock/reference checks to reach 324, with no additional
  product change required.

Physical Keychain/Keystore access, OS storage capacity, abrupt process termination, backup,
restore, reinstall and transfer remain T19. Old backups/plaintext remnants are not erased by
migration. Global key retirement still requires coordination with retained receipts and
recovery data; no keys were blindly removed. No backend/schema, admin/MFA, dependency,
environment-file, feature-flag or live-data change, commit/push, OTA, tunnel change or
publication was performed. B05, Part 1 and M1 remain incomplete. The current remainder above
and `PLAN.md` identify the next work; this report is evidence, not a second execution plan.

## B05 Local Moderation and Notification Encryption, 4 October 2026

This delivers the next two named stores from the locked B05 inventory. It does not reopen
completed screens, change live moderation or push delivery, or start another full scan.

### Contract and Fixes

- Local moderation requests and local notifications use the existing AES-256-GCM adapter on
  iOS/Android, with storage-address authentication, device-only key policy and a 2,000,000
  UTF-16-code-unit decoded limit. Web remains JSON, with no native encryption claim.
- Valid historical plaintext migrates at the same address, preserving exact original bytes,
  Unicode, unknown fields and existing ownership. Missing keys, unavailable providers,
  ciphertext tampering, invalid shapes and duplicate identities fail without blind reset,
  overwrite, deletion or fallback to plaintext. Unopened stores are not proactively migrated.
- Moderation retains its existing project/owner envelope, browser lock, current-account
  guards, retry deduplication and refusal to open the old unbound global queue. Unknown outer
  envelope metadata now survives appending a request. A display name remains insufficient
  proof to adopt an old global request.
- Cleanup review decrypts and validates without migrating or deleting the payload. Confirmation
  still applies only to the exact reviewed bytes. A later normal read that migrates plaintext
  invalidates the old review. Account, legacy-queue and snapshot guards run again after waiting
  for the native image lock. The shared adapters gain a guarded removal method; existing
  unguarded callers are unchanged. Removal releases encrypted image-reference claims only
  after the guarded mutation. Lost deletion acknowledgement still requires a fresh review.
- Notifications reuse the already delivered serialized collection adapter. The entire stored
  list is validated before mutation; damaged or unknown data are not interpreted as an empty
  list. Recipient/notification identity is encoded as a tuple, not separator-concatenated text.
  Empty avatar strings remain valid. Unknown metadata and unowned historical rows survive;
  unowned rows are neither displayed as owned nor assigned to the active account.
- Notification save input and mark-read IDs are captured before queuing. Caller mutation
  cannot change a waiting operation. Mark-read affects only the captured recipient and IDs,
  preserving later arrivals, other owners and timestamps. An explicitly empty ID is rejected
  instead of becoming mark-all. A no-op can migrate plaintext but does not change row intent.
- The [pre-edit baseline](verification/b05-local-safety-2026-10-04/baseline.json) records 0/3:
  corrupt-list overwrite, delimiter identity collision and mutable queued input. The third
  probe also encountered the old empty-avatar validation rule, so its initial empty result is
  not isolated evidence for only the queue defect. The final queue test uses valid avatars;
  the source held caller input until queue execution and now captures it immediately.

Notification data remain device-local and recipient-filtered, not newly authenticated live
account/project data. Moderation keeps its prior project/owner contract. Within-runtime queues,
existing browser locks and observed-snapshot checks do not prove OS-level cross-process
atomicity. Encryption at rest is not a replacement for access control.

### Verification

- [249/249 focused cases](verification/b05-local-safety-2026-10-04/results.json) pass using
  actual store/encryption source and authenticated Node AES-GCM with simulated OS storage,
  key providers and restarts. These cover iOS/Android/web, migration, Unicode/size boundaries,
  invalid data, key loss, tampering, failed/lost acknowledgements, concurrent replacement,
  captured input, recipient isolation, cleanup review and retry behavior. Native integration
  exercises the actual image lock and image-reference storage, including account departure,
  changed bytes and old-queue arrival while waiting to delete.
- [15/15 selected regression groups](verification/b05-local-safety-2026-10-04/regression-scan.json)
  pass: encryption, prior profile/social fixes, notification read state and access boundaries,
  moderation storage/cleanup, report drafts, settings/account safety, account isolation and
  native cover handling. 239 unrelated groups were not rerun.
- Existing moderation and notification test fixtures now load the real encryption-aware store
  through the web adapter for their original plaintext behavior checks; the new suite covers
  native encryption. The [first cleanup failure](verification/b05-local-safety-2026-10-04/regression-first-cleanup.log)
  expected one raw read, while snapshot verification now needs two. Its replacement asserts
  one review operation, two reads and no write/delete. A [second fixture failure](verification/b05-local-safety-2026-10-04/regression-second-cleanup.log)
  counted the UI's initial null reset as a second completed review; the final check distinguishes
  one reset and one populated review. Both were assertion updates, not additional product fixes.
- [TypeScript, scoped lint, runner-policy and active-source secret checks](verification/b05-local-safety-2026-10-04/checks.json)
  pass. The four changed application files have no lint warnings. AppData and its three
  previously recorded B06 warnings are unchanged.
- [Offline iOS/Android/web exports](verification/b05-local-safety-2026-10-04/exports.json)
  pass with E2E auth, launch QA and Sentry upload disabled. These are local bundles, not signed
  physical installations; existing Sentry configuration remains C05.
- [Source identities](verification/b05-local-safety-2026-10-04/sources.json) and the
  [final consistency check](verification/b05-local-safety-2026-10-04/final-check.json) bind the
  delivered sources, tests, selected regression evidence and platform bundles. The initial
  169-case pass was extended to 249 without requiring another product change.

Actual Keychain/Keystore access, OS capacity/locking, process termination, backup/restore,
reinstall and transfer remain T19. Old backups/plaintext remnants are not erased; key retirement
is not attempted. There is no physical push or live moderation acceptance in this evidence.
No backend/schema, admin/MFA, dependency, environment-file, feature-flag or live-data change,
commit/push, OTA, tunnel change or publication was performed. B05, Part 1 and M1 remain open.
The current remainder above and `PLAN.md` remain authoritative; this is delivery evidence only.

### B05 Local Safety Double-Check, 4 October 2026

The owner's requested double-check was restricted to this delivery and its direct callers,
encryption, removal and native cover-reference boundaries. No new product defect was reproduced.
Application sources, backend and admin were not changed.

- [16/16 additional review cases](verification/b05-local-safety-2026-10-04/review-results.json)
  execute the actual native storage/lock and AES-GCM source with simulated OS storage/files.
  Failed or silently ignored deletion retains ciphertext and image ownership; a lost deletion
  acknowledgement requires a fresh empty review, without recreating requests or retiring keys.
  Another encrypted store's shared image remains retained after moderation cleanup.
- The same cases verify read-only plaintext review with an unavailable key provider, equal
  notification IDs for different recipients, acknowledged retry without ciphertext rewrite,
  restored-key retry, preserved unknown metadata and malformed other-recipient rows.
- [7/7 affected regression groups](verification/b05-local-safety-2026-10-04/review-regression-scan.json)
  were rerun, including all 249 existing encryption cases, notification read-state/boundary
  checks, moderation storage/cleanup, settings and report-draft behavior. The delivery's
  broader 15-group result is retained; this was not a new full scan (247 other groups not run).
- All 12 recorded source identities and the existing iOS/Android/web bundle hashes match
  the delivery. Prior exports and type/lint evidence are retained, not mislabeled as rebuilt
  or rerun. The new review script passes JavaScript syntax validation.
- Direct caller inspection confirms the notification query has an error state rather than
  treating an initial storage failure as a successful empty result. Mutation callbacks retain
  their captured account identity; cleanup still requires explicit reviewed confirmation.

This is local source/fixture evidence, not physical key, OS, backup/restore or push acceptance.
T19, B05's named remaining stores, private event-file iOS backup exclusion and M1 remain open.
There is no reason from this review to restart the completed group or expand the locked plan.

<a id="b05-local-event-encryption-4-october-2026"></a>

## B05 Local Event Encryption, 4 October 2026

This delivers the three event stores selected by the existing plan: `localEvents`, `localRsvps`
and `localEventVisibilityState`. Their active callers include event creation/removal, RSVP,
public/local visibility, search, profile, chat sharing, notifications and native cover cleanup.
These are device-local/test-mode records. Encryption does not convert them into authenticated
production account/project data or replace server authorization.

### Contract

- The existing draft-encryption adapter provides AES-256-GCM on iOS/Android, authenticated
  storage addresses, device-only keys and a 2,000,000 UTF-16-code-unit decoded limit. No new
  cryptographic format, dependency or parallel storage system is introduced. Web keeps JSON.
- The same three storage addresses remain authoritative. Valid legacy records are fully
  validated before migration; exact original bytes, Unicode and unknown metadata survive.
  Absent data stay absent without creating a key. A same-state retry may migrate plaintext,
  but an already encrypted no-op does not rewrite ciphertext or change its timestamp.
- Reads and mutations verify their observed storage snapshot. Encryption, authentication
  and final storage guards must succeed before replacing the original. Malformed collections,
  duplicate identities, oversized content, unknown envelopes, missing/unavailable/wrong keys
  and tampering never authorize resetting, deleting or overwriting the original.
- Event operations retain their existing browser/native event lock, serialized queue,
  captured creation input, exact-ID retry and organizer-only removal. Hidden, duplicate-display,
  QA and ownerless legacy rows are retained in storage, even when omitted from display.
  Ownerless rows are not newly assigned to the current user or made removable by them.
- RSVP retains user/event tuple identity and desired-state writes. Other users and unknown
  metadata survive. Aborted reads are checked again before a migration commit. Lost write
  acknowledgement remains uncertain until desired-state retry; it is never retried as a toggle.
- Visibility retains all four statuses, unknown row metadata and own-property handling for
  prototype-like IDs. Both event and visibility writers retain exact-value acknowledgement
  reconciliation, now through the authenticated storage adapter.
- Native image-reference claims use the existing encryption-aware cover adapter. Two events
  sharing an image keep it protected until the final reference is removed. Encryption does not
  hide the plaintext reference from this adapter or authorize deletion of another store's image.
  Recovery cleanup removes its own key, not the key for the separate persisted event collection.

### Verification and Initial Failures

- [297/297 focused cases](verification/b05-local-events-2026-10-04/results.json) pass. They execute
  actual event/RSVP/visibility, encryption, native lock and cover-reference source with Node
  AES-GCM and simulated OS services. Coverage includes migration/restart, key failures,
  authentication/address binding, exact Unicode/size boundaries, concurrency, caller mutation,
  abort, damaged data, lost acknowledgements, ownership and image retention.
- [24/24 selected regression groups](verification/b05-local-events-2026-10-04/regression-final.json)
  pass after targeted fixture updates. This is explicitly aggregated: 23 passes from the
  second selected run plus the corrected account-deletion test's separate rerun. No application
  source changed between those runs. The [second run](verification/b05-local-events-2026-10-04/regression-second.json)
  and [final single-group rerun](verification/b05-local-events-2026-10-04/regression-deletion-retest.json)
  remain separate, with their real dates and results. This was not another full product scan.
- Initial visibility/publication tests assumed a fixed raw-read count. Snapshot guards add reads;
  the updated tests inject failure at actual acknowledgement/refresh boundaries and assert that
  queued operations do not read ahead. The storage test now explicitly proves a committed write
  before injecting the failed reconciliation, rather than accidentally failing before commit.
  Initial outputs are retained as `initial-*.txt` in the same evidence folder.
- The [first selected run](verification/b05-local-events-2026-10-04/regression-first.json) found two
  failing native-image groups because the updated recovery test fixture still supplied web
  encryption without its native cover adapter. The fixture now loads the real encryption adapter
  with the shared native storage, keys and cover adapter. Original image assertions remain intact.
  This was a fixture integration error, not evidence that the actual native implementation passed
  those initial tests. Initial detailed logs are retained.
- The final account-deletion assertion previously expected zero remaining keys. Saved events are
  now independently encrypted, so that expectation was wrong. The replacement asserts that only
  the exact event key remains, saved ciphertext is unchanged, and a fresh runtime can read it.
  The first 50/51 result is retained, followed by 51/51; no product change was needed.
- The [sandbox-blocked runner attempt](verification/b05-local-events-2026-10-04/runner-blocked.json)
  recorded 24 process-start errors (`cmd.exe EPERM`), not 24 application defects. The subsequent
  authorized local execution ran the actual tests. No target-read/write or network stages were selected.
- [TypeScript, scoped lint, runner-policy and active-source secret checks](verification/b05-local-events-2026-10-04/checks.json)
  pass. The three changed application files have no lint warnings. The existing AppData/B06
  warning remainder is not closed by scoped lint.
- [Offline iOS/Android/web exports](verification/b05-local-events-2026-10-04/exports.json) pass
  with test auth, launch QA and Sentry upload disabled. These are generated local bundles,
  not signed installations. [Source identities](verification/b05-local-events-2026-10-04/sources.json)
  record the delivered modules, adapter/lock dependencies and changed test fixtures.

### Limits

Queues and snapshot guards for RSVP/visibility are not a claim of native cross-process atomicity.
The event store retains its existing lock semantics; actual OS locking, Keychain/Keystore,
process termination, capacity, backup/restore/reinstall and device transfer remain T19.
Unopened legacy stores and historical backups are not proactively rewritten or erased. No
automatic key retirement, account adoption or blind global cleanup was added. Private event-file
iOS backup exclusion remains open. The already delivered recovery journal was not redesigned.

Only the three named application stores, related test fixtures/runner registration and evidence
were changed. Backend/schema, admin/MFA, dependencies, environment files, feature flags and live
data are unchanged. No commit/push, OTA, Expo tunnel change or publication was performed.
B05, Part 1 and M1 remain open; the current remainder and `PLAN.md` identify the next group.

<a id="b05-local-feed-encryption-4-october-2026"></a>

## B05 Local Feed Encryption, 4 October 2026

The next locked-plan group is delivered: `localFeed`, `localComments`, `localCommentLikes`,
`localLikes`, `localHiddenPosts` and `localStoryLikes`. These six modules contain seven storage
addresses because `localFeed` owns both posts and stories. Call sites and direct key consumers
were checked only for this group. Most payloads serve device-local/test mode; profile-photo story
likes and local-comment interactions can also use these local stores in live mode. No local record
has been promoted to authenticated backend authority or assigned a new account/project origin.

### Contract and Fixes

- The shared, feed-scoped `localFeedStorage` helper serializes reads, migration and mutations per
  collection. It reuses the existing AES-GCM/device-only SecureStore adapter, unchanged addresses
  and native cover-reference adapter. Web retains JSON. The decoded bound is 2,000,000 UTF-16
  code units, with the existing separate encrypted-envelope bound.
- Complete schema validation precedes migration or mutation. Original legacy bytes, whitespace,
  Unicode and unknown metadata survive migration. Malformed, oversized, duplicate-identity,
  unauthenticated or unavailable-key records are not silently replaced with empty collections.
  Input objects are copied before queueing. Snapshot and cancellation guards run again at commit.
- Lost write acknowledgements remain errors. A desired-state retry uses the same identity, does
  not toggle state, and does not refresh timestamps or rewrite already confirmed identical state.
  Comments retain nested replies, exact post/owner checks and promotion of replies on parent removal.
- [Pre-change reproductions](verification/b05-local-feed-2026-10-04/baseline.json) confirm three
  mechanisms: corrupt story data could be overwritten; adding a sixth story removed an older
  story belonging to another owner; and account-specific unhide could consume an ownerless row.
  These are fixed. Publication no longer prunes old/QA/duplicate-display rows or evicts stories.
  Existing display deduplication remains, now using structural tuples instead of delimiter strings.
- Post/story retry IDs cannot overwrite another owner or different content. Removal requires an
  explicit matching owner. Hidden-post aliases still match, but account-specific read/clear/unhide
  no longer adopts ownerless records. The existing explicitly global local-hide operations retain
  their separate meaning; no new caller or automatic global cleanup was added.
- Original metadata, false reactions and hidden markers remain. Native image ownership is retained
  before encryption hides references and released only when the final participating store removes
  its reference. The actual native adapter is exercised for a shared post/story/comment image.

### Verification

- [734/734 focused cases](verification/b05-local-feed-2026-10-04/results.json) pass on simulated
  iOS, Android and web branches. Actual modules, encryption and native reference code execute;
  only OS/key/storage services are simulated. Tests cover migration/restart, address binding,
  key/provider failures, tampering, truncation, future envelopes, exact Unicode size boundaries,
  lost acknowledgements, queued operations, replacement during encryption/decryption, cancellation,
  other owners, nested comments, input mutation and shared image lifetime.
- [18/18 selected regression groups](verification/b05-local-feed-2026-10-04/regression.json) pass
  in one run, including the prior 297 event tests, crypto/cover checks, existing comments/reactions,
  composer ownership and story publication/recovery/deletion behavior. Existing tests now load the
  actual new helper and encryption adapter; their assertions were not weakened.
- The initial lint invocation exited successfully but reported two existing duplicate type-import
  warnings. They were missed in the first progress update, caught by the evidence assertion, and
  fixed by combining the imports. [Original lint](verification/b05-local-feed-2026-10-04/lint-initial.json)
  is retained. [The emitted test-runtime JavaScript is identical](verification/b05-local-feed-2026-10-04/import-cleanup.json).
  The 18-group evidence precedes this type-only cleanup; all 734 focused cases, type checking,
  lint and platform exports were run again afterward. No functional source changed after that run.
- [Final type/lint/runner-policy/source-secret checks](verification/b05-local-feed-2026-10-04/checks.json)
  pass; all seven affected application files have zero lint errors/warnings. Existing unrelated
  B06 warnings remain open. [Source fingerprints](verification/b05-local-feed-2026-10-04/sources.json)
  and [offline iOS/Android/web exports](verification/b05-local-feed-2026-10-04/exports.json) identify
  the candidate. Test auth, launch QA and Sentry upload were disabled. The existing Sentry
  organization/project configuration warning remains under C05.

### Limits and Next Group

These queues and snapshot guards do not establish cross-process/cross-window atomicity. Actual
Keychain/Keystore, process termination, backup/restore/reinstall, storage exhaustion and device
transfer remain T19. Old unopened data and historical copies are not proactively rewritten;
no new retention rule, key retirement, automatic account adoption or cleanup is introduced.
Bulk replacement APIs remain explicit replacement APIs, not merge operations. Backend authorization,
public read policies and existing screen-level account guards are unchanged.

Only these app storage modules/helper, related test loaders/runner registration and evidence were
changed. No screen redesign, backend, admin/MFA, dependency, environment-file, feature-flag or live
data change; no commit/push, OTA, Expo tunnel change or publication. Next: the two question stores,
then four service/membership stores, private iOS event-file backup exclusion and physical T19.
B05, Part 1 and M1 remain open. `PLAN.md` is still the sole execution plan.

<a id="b05-local-question-encryption-4-october-2026"></a>

## B05 Local Question Encryption, 4 October 2026

The next locked-plan group is delivered: `localQuestions` and `localAnswers`. The existing
device-local preview stores retain their addresses and roles. Live question/answer APIs,
backend policies, admin, language catalogs and authentication are unchanged. No local row
has been assigned new account/project provenance or promoted to backend authority.

### Contract and Fixes

- Both collections reuse the existing authenticated encryption/device-only key adapter on
  iOS/Android and JSON on web. Complete collection validation precedes migration and mutation.
  Migration retains the original decoded bytes, unknown metadata, Sorani text, anonymity,
  authors, question references and statuses, including `pending` and legacy absent answer status.
- Invalid/partial/duplicate-ID collections, unknown encrypted versions, unavailable keys,
  tampering and oversized data produce errors without silently replacing the original.
  The decoded limit is 2,000,000 UTF-16 code units. Native image claims remain in force while
  encrypted records retain references; keys are not automatically retired or reset.
- [Pre-change reproductions](verification/b05-local-questions-2026-10-04/baseline.json) demonstrate
  malformed question and answer stores being overwritten, plus the screen's parallel deletion
  removing answers even when question ownership did not match. All three probes are fixed.
- A question-family queue orders both stores in one runtime. Input snapshots are captured before
  waiting. ID retries cannot replace a different author, parent, body or question anonymity.
  New content preserves older/QA/duplicate-display rows on disk. Display deduplication uses
  structural tuples. Anonymous and named question variants remain distinct. Counts include only
  published answers and safely handle prototype-like IDs.
- Deletion requires an explicit matching owner and validates both collections first. It persists
  `localDeletionPending` on the owned question, removes only that parent's answers, then removes
  the parent. Failed acknowledgements stay errors. A subsequent question read/retry can finish
  that already-recorded intent after restart; missing data alone never authorizes child deletion.
  Unrelated questions/answers survive each step. Replies to a deleted/pending-deletion locally
  authored parent fail, with parent rechecking at the native commit boundary.
- The screen now invokes one coordinated deletion and navigates/updates success state only after
  acknowledgement. The unused bulk replacement and unrestricted answer-cascade entry points
  were removed after checking their callers. Final review also ensured mutation return values
  apply the same display filtering as reads, so hidden QA rows do not flash back into the list.

### Verification

- [278/278 focused cases](verification/b05-local-questions-2026-10-04/results.json) pass across
  simulated iOS, Android and web. Actual store/helper, encryption and native cover code execute.
  Coverage includes malformed/legacy input, Unicode size boundaries, key failures, address binding,
  concurrent owners, mutable caller input, changed stored authority, interrupted deletion at each
  of its three writes before/after acknowledgement, restart, related-parent guards, shared images,
  anonymity/status preservation and the actual screen deletion handler.
- [7/7 selected regression groups](verification/b05-local-questions-2026-10-04/regression.json)
  pass after the final correction: runner policy, draft encryption, native cover encryption,
  this question suite, active-source secrets, creation drafts and existing question-client behavior.
  The initial runner could not spawn its local child processes in the sandbox; that
  [tool restriction](verification/b05-local-questions-2026-10-04/runner-sandbox-blocked.json)
  is preserved and is not counted as an application failure or as a passing test.
- [Type/lint checks](verification/b05-local-questions-2026-10-04/checks.json) pass; all four
  affected app files have zero lint errors and warnings. [Source fingerprints](verification/b05-local-questions-2026-10-04/sources.json)
  and [final offline exports](verification/b05-local-questions-2026-10-04/exports.json) identify
  the exact iOS/Android/web candidate. Exports were repeated after the final display-filter change.
  Test auth, launch QA and Sentry upload were disabled. The pre-existing Sentry configuration
  warning remains under C05; these exports are not signed mobile installations.

### Limits and Next Group

OS/key/storage services are simulated. The family queue and persisted intent provide same-runtime
ordering and retry/restart recovery, not atomicity across independent processes/windows. Unknown
old data is retained rather than repaired automatically. Physical Keychain/Keystore, process kill,
storage exhaustion, backup/restore/reinstall and device transfer remain T19. Existing global local
preview data is not relabeled as authenticated account/project storage. The screen-handler tests
are isolated executions, not new browser screenshots or physical interaction acceptance.

Next: `localServices`, `localServiceReviews`, `localServiceReviewState`, `localMembership`, then
private iOS event-file backup exclusion. Four named modules remain. B05, Part 1 and M1 are still
open. No backend, admin/MFA, dependency, environment-file, feature-flag or live-data changes;
no commit/push, OTA, Expo tunnel change or publication. `PLAN.md` remains the only execution plan.

<a id="b05-local-service-membership-encryption-4-october-2026"></a>

## B05 Local Service and Membership Encryption, 4 October 2026

The four remaining named local stores are delivered: `localServices`, `localServiceReviews`,
`localServiceReviewState` and `localMembership`. Existing addresses and device-local preview
roles remain. Backend APIs, payment providers, database policies, admin and MFA are unchanged.

### Contract and Fixes

- A shared `privateLocalRecord` helper serializes each address, validates complete records and
  reuses the existing AES-GCM/device-only SecureStore and native image-reference adapters.
  Web retains JSON. The decoded limit is 2,000,000 UTF-16 code units. Input snapshots are captured
  before queueing; stored authority is rechecked before committing, including inside the native
  image lock. Missing keys, corrupt/partial/duplicate-identity data, oversized payloads, tampering
  and unknown envelopes cannot silently replace an existing record with defaults.
- Legacy migration retains exact decoded bytes, whitespace, Sorani text and unknown metadata.
  The membership store retains both its old singleton shape and array shape until a real change.
  Absent legacy membership fields are defaulted only in the returned view, not rewritten on read.
- [Seven pre-change reproductions](verification/b05-local-services-membership-2026-10-04/baseline.json)
  cover four malformed-store overwrites, deletion of an ownerless review labelled `You`, loss of
  another account's membership metadata and silently dropped prototype-like service IDs. These
  behaviors are fixed; an explicit matching owner is now required for provider/review removal.
- Provider retries cannot replace a different owner or different service content. An owned review
  can still be intentionally edited with its existing ID, while another author/provider cannot
  be substituted. Identical retries retain timestamps, unknown metadata and encrypted bytes.
  Display deduplication uses structural tuples; QA/display duplicates are not pruned from storage.
- Review-state merges retain unknown fields and false flags and support IDs such as `__proto__`
  without changing object prototypes. Local feature/review flags are not backend approval.
  Explicit bulk-save APIs retain their replacement contract; no new automatic caller was added.
- Local membership changes are queued read-modify-write operations preserving unrelated accounts
  and metadata. Repeating the same activation does not extend its renewal date; cancel/reset
  preserve ID, creation time and unknown fields. Missing free membership reads do not write.
  Actual live membership queries in swipe, user profile, own profile and settings still select
  the server API with no fallback to local entitlement data, including when the API fails.
- Native image references remain protected while encrypted records own them and are released
  only after the final participating reference is removed. Service deletion now catches local
  storage errors and updates success/cache state only after acknowledgement. Existing error
  copy is reused; no redesign or new translation strings were introduced.

### Verification

- [433/433 focused cases](verification/b05-local-services-membership-2026-10-04/results.json)
  pass on simulated iOS, Android and web branches. Actual stores/helper, encryption, image
  reference code, membership query selectors and the service deletion callback are executed.
  Tests cover restart/migration, exact Unicode bounds, key/IO failures, lost acknowledgements,
  concurrent owners, mutable inputs, changed stored authority, ownerless reviews, valid review
  edits, idempotent membership changes, singleton records and shared native image lifetime.
- [10/10 selected regression groups](verification/b05-local-services-membership-2026-10-04/regression.json)
  pass: runner policy, draft/cover encryption, the focused suite, source secrets, creation drafts,
  event/service upload recovery, image ownership, payment contracts and service-client behavior.
  The existing image-ownership fixture now loads the actual helper/encryption adapter, with its
  original assertions retained. The first runner was blocked by child-process permissions;
  [its result](verification/b05-local-services-membership-2026-10-04/runner-sandbox-blocked.json)
  is retained and is neither an app failure nor a passing run.
- [Type/lint checks](verification/b05-local-services-membership-2026-10-04/checks.json) pass.
  All six affected application files have zero errors/warnings. An initial TypeScript inference
  error in review-state's empty-object factory was corrected with an explicit generic before
  the final tests. Unrelated B06 warnings remain open.
- [Source fingerprints](verification/b05-local-services-membership-2026-10-04/sources.json) and
  [offline platform exports](verification/b05-local-services-membership-2026-10-04/exports.json)
  identify the final iOS/Android/web candidate. Initial Hermes subprocesses were sandbox-blocked;
  the final local rerun completed. Test auth, launch QA and Sentry upload were disabled. The
  existing Sentry organization/project warning remains C05, not a new resolved configuration.

### Limits and Next Step

OS persistence/crypto services are simulated. Queues provide same-runtime ordering and snapshot
guards, not cross-process transactions. No physical Keychain/Keystore, process-kill, backup/restore,
reinstall, low-storage or device-transfer acceptance is claimed; these remain T19. This does not
prove new backend authorization or live UI acceptance. No automatic account/project adoption,
global cleanup or key retirement was added. Old unopened data and historical copies are retained.

All 15 named storage modules in the current B05 inventory are now delivered. Next is private
iOS event-file backup exclusion, then the already registered remaining work. B05, Part 1, M1
and physical T19 remain open. No backend/admin/MFA, dependency, environment-file, feature-flag
or live-data changes; no commit/push, OTA, tunnel changes or publication. `PLAN.md` remains the
only execution plan.

<a id="b05-local-service-membership-review-4-october-2026"></a>

## B05 Local Service and Membership Review, 4 October 2026

The owner requested a double-check of the immediately preceding four-store delivery. This
review is limited to that source change, its callers, encryption/image adapters and evidence.
No new defect was reproduced and no application/backend code was changed.

- [70/70 supplementary checks](verification/b05-local-services-membership-review-2026-10-04/results.json)
  pass. Interrupted deletion/state/cancellation before write and after lost acknowledgement
  retain unrelated rows and retry without a second mutation. Real `userIds.ts` alias comparison
  is exercised rather than an equality stub; ownerless records still cannot be adopted/deleted.
  Bulk provider writes snapshot nested input before queueing. The actual service-deletion
  callback reports failure, not success, after an unacknowledged write and permits a safe retry.
- Native checks execute the actual image lock/reference code. A replacement while the mutation
  waits for that lock prevents commit. Losing the key after the storage write does not reset
  ciphertext; restoring the same test key permits an idempotent retry. Shared image claims
  survive interrupted provider deletion until the last owning review is removed.
- [10/10 regression groups](verification/b05-local-services-membership-review-2026-10-04/regression.json)
  were rerun successfully, including all 433 existing storage/screen checks, encryption/image
  contracts, creation/recovery, payment authority, service-client behavior, runner policy and
  source secrets. These counts overlap and are not a new total or an app-completion percentage.
- [Fresh type/lint and evidence checks](verification/b05-local-services-membership-review-2026-10-04/checks.json)
  pass with zero lint errors/warnings in all six affected app files. All 16 prior source
  fingerprints and all three existing platform exports match the preceding delivery. The
  exports were checked, not rebuilt; their original Sentry/C05 limitation is unchanged.

These are source executions with simulated OS/key/storage services, not physical T19,
cross-process atomicity, signed installations or live acceptance. The previous contract and
its stated limitations remain. Next is still B05 private iOS event-file backup exclusion.
B05, Part 1, M1 and physical T19 stay open. Only an additional executable review and evidence
were added, with this status update in the sole `PLAN.md`; no admin/MFA, backend, environment,
dependency, feature-flag, live-data, commit/push, OTA, tunnel or publication change was made.

<a id="b05-ios-event-cover-backup-4-october-2026"></a>

## B05 Private iOS Event-Cover Backup, 4 October 2026

This is Part 1 step 5 in the same locked plan, not a new storage scan. The pre-change code
saved durable event-cover bytes under Documents without applying Apple's resource exclusion
flag. Existing Android rules and encrypted stores are retained. The original 37 cover checks
passed before this change but did not test iOS backup attributes.

### Delivered Source

- A local Expo module applies and rereads `isExcludedFromBackup` on the private root, owner
  directories and files. Its launch subscriber handles existing owners, covers, scratch and
  marker files. Failed startup protection is retried before later private saves. No content,
  owner identities, stored paths, file lifetimes or encryption keys are migrated/deleted.
- The module derives Documents from the OS, accepts only hashed owner components and expected
  image filenames, and refuses symbolic links, unexpected nested directories and path escapes.
  The root and owner are protected before private bytes; empty scratch, written scratch and
  moved/reused targets are checked again. Native errors are not returned with private paths.
- Actual `localEventCover.native.ts` uses the iOS bridge before file writes and before success.
  Missing/older modules, refused flags and uncertain acknowledgement fail closed. Existing
  content-addressed reuse, leases, account guards and conservative cleanup remain in place.
  Android resolves the existing app-wide-policy branch; web does not import the native bridge.
- Existing `withPrivateDeviceBackup.cjs` now refuses missing iOS module registration/source or
  a weakened AsyncStorage flag. Expo's installed autolinker generates the native module and
  launch subscriber into its provider. Git/EAS ignore rules now exclude only root generated
  `/ios/` and `/android/`, preserving the nested local module's source in build archives.

Apple documents the directory flag and reapplication after saves, but explicitly describes
exclusion as system guidance, not a guarantee that content can never appear in a backup or
restore. This change is not image encryption and does not remove historical backups.
[Apple backup guidance](https://developer.apple.com/documentation/foundation/optimizing-your-app-s-data-for-icloud-backup).
Local Expo modules require a new native build; Expo Go or a JS-only update cannot install this
module. On those older hosts, local private cover saving refuses to proceed rather than claiming
protection. Remote image references are unchanged.
[Expo native module guidance](https://docs.expo.dev/workflow/customizing/).

### Verification

- [50/50 runtime checks](verification/b05-ios-event-cover-backup-2026-10-04/runtime.json) execute
  actual TypeScript with a simulated native bridge. They cover save ordering, existing/reused
  bytes, missing/mismatched modules, strict acknowledgements, sanitized failures, retry without
  rewriting, lost move acknowledgements, account/timeout races, cleanup failure, path rejection
  and unchanged Android/remote-reference behavior. Final boundary checks also cover Unicode
  line/paragraph separators; native filename validation enforces exact ASCII byte lengths.
  The [initial 44/46 result](verification/b05-ios-event-cover-backup-2026-10-04/runtime-initial.json)
  had two test-side type mistakes when inspecting mixed log rows; assertions were corrected,
  not relaxed, and both late-move scenarios pass.
- [24/24 build-policy checks](verification/b05-ios-event-cover-backup-2026-10-04/native-linking-policy.json)
  verify packaging, real Expo autolinking, the [generated provider](verification/b05-ios-event-cover-backup-2026-10-04/ExpoModulesProvider.swift),
  prebuild failure guards, unchanged Android XML and AsyncStorage settings. These are native
  configuration-generation checks, not native compilation or Apple filesystem execution.
- [12/12 selected groups](verification/b05-ios-event-cover-backup-2026-10-04/regression.json)
  pass: runner/EAS/source-secret policies, backup policies, runtime suite, encrypted image
  references, native save/cleanup, writer/final-draft/durable ownership and event/service images.
  The counts overlap; they are not an overall app-completion percentage.
- [Type/lint and limitations](verification/b05-ios-event-cover-backup-2026-10-04/checks.json)
  record a passing typecheck and three affected app files with zero lint errors/warnings.
  [Offline exports](verification/b05-ios-event-cover-backup-2026-10-04/exports.json) pass on all
  three platforms; the custom module name is present only in the iOS bundle. These are JS/Hermes
  bundles, not signed apps. [Source identities](verification/b05-ios-event-cover-backup-2026-10-04/sources.json)
  record the final implementation and tests.
- First runner/Hermes starts were blocked by sandbox process permissions; original artifacts
  are retained alongside successful approved local reruns. The existing Sentry organization/
  project warning remains C05. No configuration secrets were changed or uploaded.

### Native Acceptance Still Open

The Swift implementation and its native Foundation harness **have not been compiled or run**
on this Windows host. `node scripts/ios-event-cover-backup-native-check.cjs` correctly refuses
to report a passing native result here. Its macOS runner compiles the actual Foundation policy
and exercises existing/new/replaced files, flag readback, retry, malformed paths and symlinks
in generated temporary fixtures. That future result will still not replace an iOS app build.

Before closing this B05 boundary, run that harness on a Mac and compile the actual Expo iOS
module with CocoaPods/Xcode in a custom test build. Physical T19 must then verify upgrade-time
handling of old covers, locked/unlocked storage, low-storage/error recovery, backup/restore,
reinstall, transfer and process interruption. No physical or signed-build pass is claimed.
B05/Part 1/M1 therefore remain open with that explicit dependency; next independent code is
the already registered B06 warning cleanup. No new task ID or plan is created.

No backend, admin/MFA, dependency version, environment file, feature flag, live-data, publication,
commit/push, OTA or tunnel change. No prior completed storage group was reopened.

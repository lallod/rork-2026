# Media recovery: account and environment boundary

Evidence for A02 in the existing `PLAN.md`, not a new work plan.
Date: 2026-09-27. Git base: `69f658380854e2dad909d1345e044c22c5ed9fb8`.
Tests used the changed working-tree sources below, not a clean commit or signed build.

## Reproduced defect and delivered change

Eight initial isolated cases failed against the old global upload-recovery journal:
legacy/corrupt data was not safely preserved and records were not bound to a backend.
This is a specific previously uncovered boundary, not a reason to reopen completed
profile-image, reporting, or native-picker work.

- New v2 journals have separate account/project addresses and matching envelopes.
  Account and environment are checked around asynchronous storage operations.
- The projectless v1 journal is never read, replayed, migrated, or removed. Its bytes
  remain untouched. This is quarantine, not recovery or an assertion about its owner.
- Malformed, mixed, duplicate, oversized, and invalid-path v2 records fail closed.
  No valid subset is silently salvaged at the expense of unknown records.
- Writes verify the original snapshot and read back the written value. Storage
  errors and account/environment changes do not report a successful save.
- Cooperating browser instances share a Web Lock. Missing/busy locks produce an
  explicit retry error. Native operations remain serialized within one runtime.
- A changed journal snapshot during server reads prevents subsequent remote
  cleanup using that stale snapshot.
- A successful publication is no longer rolled back merely because clearing its
  local tracking entry failed. The entry can remain for later reconciliation.
- Five new recovery errors have explicit Sorani entries. The new behavior suite
  is included in the existing `active-app:media-upload-check` command.

## Executed evidence

All tests below ran locally with isolated fixtures where transport/storage were
needed. No real account, database, storage object, or service setting was changed.

| Check | Result |
| --- | --- |
| `node scripts/media-recovery-scope-check.cjs` | 41/41 pass; initial eight failed before the fix. The stale-snapshot case also failed before its specific guard. |
| `pnpm active-app:media-upload-check` | Pass, including the existing media-integrity and verification-recovery checks plus the new suite. |
| `node scripts/report-media-safety-check.cjs` | 38/38 pass after the final recovery change. |
| `node scripts/discussion-safety-behavior-check.cjs --area=reports` | 15/15 pass. |
| `node scripts/edit-profile-safety-check.cjs` | 52/52 pass. |
| `pnpm rork:check` | Typecheck passes; lint passes with the same two existing cleanup warnings in OnboardingDraftCleanup and RegistrationDraftCleanup, retained under B06. |
| `pnpm i18n:check` | Pass; no missing active-source classifications. This is not human linguistic acceptance. |

The 41-case suite covers legacy preservation, wrong account/project, malformed
envelopes/items, capacity limits, storage/read-back failures, account changes and
round trips, independent browser instances, stale cleanup snapshots, and the
successful-publication/local-cleanup-failure boundary.

## Tested source identity

SHA-256 of the relevant final working-tree files:

| File | SHA-256 |
| --- | --- |
| `rork-2026-main/expo/lib/media/mediaUploadRecovery.ts` | `47434b6f102146bfcb14c9a56450cbc46a7a4b0dd6fe4b11b8b2f1be654cb851` |
| `rork-2026-main/expo/lib/media/mediaUploadRecoveryQueue.ts` | `b3ed18316b3bc078219c138828696fdebdb1e20f6b7f114b74ea68c36e0fd020` |
| `rork-2026-main/expo/lib/media/storage.ts` | `ff6810ada44e43d4b4efabce49006b215fd030be53296cb5b47affaf10289fa1` |
| `rork-2026-main/expo/lib/i18n/soraniManual.ts` | `7328d34eb2e11885507aa4a7baf8543ea99b53c6025a9858002ff51a2b595fab` |
| `scripts/media-recovery-scope-check.cjs` | `3a582d64793aead4055549b26d2c4b690377c9948d41410671078a8385a6b241` |
| `scripts/report-media-safety-check.cjs` | `44ba7a2f018b4c3ea2792f1ad710d4b73a965141f43d79ed6e8cac3d6794b622` |

## Boundaries preserved

No new browser gallery, native build, physical device, staging/RLS test, deployment,
commit, or push was performed. Existing native and visual evidence is not replaced.
Read-back and snapshot checks are not a cross-process atomic compare-and-swap.
The shared Web Lock only coordinates clients that follow that same lock protocol.

The existing non-report orphan-cleanup policy still uses server metadata reads.
This change does not prove cross-client publication lifetimes or last-reference
ownership of shared images; those remain under A04/A06. Private report evidence
continues to require positive linkage before its journal entry is retired.

The old journal has no automatic recovery, export, or deletion path. Old content
cannot safely be assigned to a project just from its account ID. Other A02 stores
keep their existing delivered protections. The earlier malformed story-retirement
marker/help limitation is not claimed solved by this media-only change; its exact
status must be reconciled with newer story evidence before any implementation.

## Existing scope evidence reused for A01

The existing 71-route/14-state register and previous mobile/member-account reports
were reused, not repeated. Current Supabase chat offers a call-request message,
not an RTC call; demo gifts are hidden in live mode. Production payment flags remain
off. These observations do not authorize adding calls, gifts, or activating payment.
Payment inclusion remains H07; the final candidate identity remains C04.

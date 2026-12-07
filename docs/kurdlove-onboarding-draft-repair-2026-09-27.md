# KurdLove: Explicit Damaged Profile Draft Removal

## Scope

Local app/storage changes only. No backend changes, migrations, real account writes/deletions, commit, push or publication. This is one completed part of the release plan, not whole-app acceptance.

## Completed

1. A damaged profile setup draft at the current canonical account/project/mode address can be reviewed and explicitly discarded. Review never restores or displays the damaged content. Cancel leaves the exact original bytes unchanged.
2. Parsed contradictory identities, unsupported versions, oversized records and unproven legacy addresses remain protected. No legacy payload is opened or silently assigned to the active account.
3. A fresh reset UUID distinguishes the new empty record from every earlier empty snapshot. Subsequent saves preserve this identity, blocking cooperating stale sessions from reviving old data. Snapshot changes, account departure, deletion markers and storage failures still prevent unsafe writes.
4. The same confirmation is available beside the storage warning inside profile setup. Removing the saved damaged copy does not discard the user's current on-screen entries. The failed editing session remains unsaved with explicit feedback; reopening setup starts a fresh session that can save normally.
5. Settings describes the existing user-controlled retention behavior and shows a saved timestamp only for validated drafts. There is no silent age-based expiry. [Engineering retention rules and remaining protection work](kurdlove-device-draft-retention.md) are documented separately.
6. New notices have English/Sorani translations. Confirmation actions retain 48-point minimum targets and wrap on small screens. The compact inline version avoids repeating the full settings introduction.

## Verification

- 29 new actual-source storage cases in `scripts/onboarding-draft-repair-check.cjs` pass. They cover malformed records, scope contradictions, reset identity/ABA protection, repeated repair, storage/crypto failures, cancellation/account changes, deletion races, separate web runtimes and preservation of legacy bytes.
- The existing 45 draft-safety and 40 cleanup cases also pass.
- [22 selected scan groups](../tmp/master-scan/2026-09-27T15-00-40-908Z-6bbf1643/results.json) plus [six deletion regressions](../tmp/master-scan/2026-09-27T15-08-51-485Z-bd746f9f/results.json) pass: **28 distinct groups**. This is not the complete 224-group registered suite. Includes TypeScript/lint, language coverage, route/button/configuration checks, account cleanup and adjacent event/story/verification/chat/outbox deletion behavior.
- [Settings cleanup checks](../tmp/onboarding-repair-settings-mobile-2026-09-27/results.json): five isolated WebKit/Chromium mobile contexts, English/Sorani, both themes, 320/390/393-point portrait and 844x390 landscape. Review/cancel/discard, real cooperating-tab conflicts, simulated account-deletion startup retry, no content leakage and no horizontal overflow pass.
- [Profile editor checks](../tmp/onboarding-repair-editor-mobile-2026-09-27/results.json): five contexts on the same final app build. Inline damaged-copy removal preserves typed text; a fresh session saves under the reset identity. All four setup steps, normal draft restoration/autosave and cooperating-tab conflicts pass.
- The first editor browser run exposed an immediate JSON parse in the test while asynchronous deletion was still pending. The test now waits for the original damaged bytes to change before parsing. All five contexts pass on rerun; no application failure was hidden or skipped.
- Browser fixtures intercept remote requests and forbid real writes. They are not genuine provider, native-storage or backend authorization acceptance.
- [Normal web/iOS/Android exports](../tmp/onboarding-repair-export-2026-09-27/) pass with demo/E2E flags disabled. These are JS/Hermes exports, not signed native installations. The existing Sentry organization/project configuration warning remains open.
- The ordinary development preview on port 8100 still opens the authentication view. Isolated test browsers/servers are closed after testing.

## Visual Evidence

- [Small Sorani settings confirmation](../tmp/onboarding-repair-settings-mobile-2026-09-27/chromium-320x568-ckb-kurdlove-damaged-review.png).
- [Dark Sorani inline confirmation](../tmp/onboarding-repair-editor-mobile-2026-09-27/webkit-390x844-ckb-midnight-inline-damaged-review.png).
- [Landscape inline confirmation](../tmp/onboarding-repair-editor-mobile-2026-09-27/webkit-844x390-ckb-kurdlove-inline-damaged-review.png).

## Remaining

1. Explicit damaged registration-draft disposal is addressed in the [following package](kurdlove-registration-draft-cleanup-2026-09-27.md). Legacy data still requires provable ownership/project provenance and a separate action. Discard is not recovery of lost content.
2. Application-layer encryption/backup-exclusion design and safe marker retention/compaction. AsyncStorage remains unencrypted at the application layer; local removal is not forensic secure erasure.
3. Genuine staging signup/profile-save/deletion flows and physical iOS/Android storage failures, process death, keyboard, large text and screen-reader acceptance.
4. Broader app/admin, provider, legal/operator and monitoring gates remain in the [three-part execution plan](../PLAN.md#execution).

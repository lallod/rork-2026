# KurdLove: local saved items, package 28

Date: 2026-09-15. Status: locally implemented and verified against the final source and normal web export. Not whole-app or native acceptance.

## Scope And Fixes

- Strict validation of the whole shared saved-items store: only a missing key means an empty list. Damaged JSON, invalid foreign rows, duplicate IDs/targets, invalid types, identities, dates and optional fields reject reads/writes without changing original bytes.
- Legacy unowned rows are retained but never adopted by the current account. Unknown metadata, hidden QA rows and other accounts' data are preserved. There is no destructive automatic reset, cleanup, rollback or replay.
- One in-runtime queue serializes reads and writes. Inputs are snapshotted, cancellation is consumed by queries, and a failed operation does not poison the queue.
- Explicit desired-state writes replace blind toggles. Repeating a confirmed save/remove is a no-write no-op. Lost acknowledgements therefore cannot silently undo the intended action.
- Shared `useLocalSavedItem` controller covers PostCard, event, service, question and user-profile screens. It retains the intended state for retry, blocks immediate double clicks and unresolved reads, checks confirmations, suppresses departed-account/target callbacks and separates confirmed writes from cache failures.
- Local previews in live Supabase mode use the authoritative auth owner for bookmarks, even while old profile data are visible. Existing live bookmark transports and other screen actions are not redesigned in this package.
- The profile Saved tab has explicit local read error/retry rather than a false empty state. Existing confirmed rows can remain visible on a background read error. Feedback uses a compact translated row with a 48x48 retry control.
- Browser verification exposed a legacy 250ms question-button timer that blocked immediate local retry after failure. The local path now relies on the actual pending-operation lock; the old live path is unchanged.
- Profile canonicalization previously used the wrong numeric-ID offset. New saved rows retain the original route identity and compare through the existing shared user-ID helper. This prevents new bookmarks from pointing at a different profile. Old ambiguous rows are not guessed or automatically rewritten.
- Three English/Sorani feedback strings are added to the existing catalog. No theme change or new dependency.
- Profile read feedback stays inside the open options menu. Disabled-on-error controls no longer announce that saving is busy; accessibility busy state follows actual pending/fetching work.

## Verification

- 101/101 actual-source isolated checks PASS: corrupted/foreign/legacy data, metadata, types/aliases, route identity, duplicate new IDs, same-state retry, both directions of acknowledgement loss, read/write queue order, mutable input, aborted reads, hook double clicks, account/target departure and return, invalid confirmations, cache failures and consumer wiring.
- Prior synthetic activity suite 105/105 and synthetic profile suite 62/62 PASS.
- Final-source TypeScript and lint PASS, including the accessibility correction. An earlier hook return-type mismatch was corrected before the final source verification.
- Final-source Sorani coverage PASS: 699 files, 57,557 occurrences; 3,093 active user-visible sources, 413 dynamic source patterns, zero missing; 237 runtime patterns and 12 font checks PASS. This is catalog/scanner evidence, not human translation approval or native shaping verification.
- Preliminary browser run exposed the question retry timer; after its fix both selected scenarios passed in English 390x844. Those runs preceded the final ID fix and are not final-source evidence.
- Two subsequent 18/18 browser matrices passed after the ID fix, then profile-menu feedback placement. They preceded the final accessibility busy-state correction and are preliminary only.
- Final-source browser matrix: **18/18 PASS**, three cases on each of English/Sorani 390x844 and 320x640, English 360x640 and English desktop 1280x900. Two new scenarios cover all five writers plus the Saved-tab reader; the third is the previous comment corruption/lost-acknowledgement regression. Each invocation leaves 109/112 scenarios unselected; this is not a fresh full interaction-suite run. Assertions include visible feedback, 48x48 retry, no stuck aria-busy after read failure, unchanged corrupt bytes, save/remove retry and correct profile route identity.
- Final screenshots inspected: English 390x844 post read error and Sorani 320x640 profile-menu read error. Both show the error and retry without clipping. Older underlying profile/header and Feed compact-layout issues remain in P04/U03/U05.
- Fresh normal web export PASS with `ALLOW_DEMO_ACCESS=false`, `ENABLE_E2E_AUTH=false` and `REQUIRE_AUTH=true`. All **71/71 signed-out routes PASS** at 390x844, including access boundaries, no unexpected origin, horizontal overflow or page/console errors. The full literal route array was extracted with the TypeScript AST and passed explicitly; this was not the smaller default route selection. It does not prove authenticated content or native behavior.
- Normal artifact check PASS: eight text files, two JavaScript files; pattern/decoded-string checks and expected project origin. Zero known private-secret values were available to compare. Excluded: 34 PNG, one ICO and six TTF files. This does not prove native binaries, Git history, image/font metadata, arbitrary obfuscation, runtime injection, endpoint flow or credential validity.
- **100/100 default local master stages PASS**. Evidence: `tmp/master-scan/2026-09-15T13-38-51-010Z-78290c7a/results.json`, completed `2026-09-15T13:44:22.63Z`; `completed=true`, `testSimulation=false`, no non-passing stages. The runner leaves 34 other stages unrun; the focused browser and full signed-out route matrix were executed separately. Staging/native/provider/physical approval is not inherited from the local checks. No new GitHub CI run is claimed.

## Evidence

- Screenshots: `expo/.tmp/local-saved-storage/<language>-<width>x<height>/`, including each surface ready/saved/read-error and `saved-list-read-error.png`. Ignored local artifacts, not automatically committed.
- Final fixture entry: `entry-dc8f8f07a731e3bf29bf3eeb72523220.js`, 8,185,783 bytes, SHA256 `C51A9ADFF6D042D75838070AD99CC6D1A3D8B9F564B0087016B15E058D4A86E1`. The normal export replaces the fixture in dist after browser verification.
- `localSaved.ts`: SHA256 `8E290E39F6B8809263404A36E05F62815DFFBEF606C0CEC5F71398053B979A30`.
- `useLocalSavedItem.ts`: SHA256 `E32C20625091E331E4BFDB11A39075EA55F9FE4E1BDFDD81CBEA827FBA224F70`.
- `LocalSavedFeedback.tsx`: SHA256 `FA83FC316B0CADFF85D2B1B816DD75F136788C09CC398FA1EDDDD8709326E6D9`.
- `web-interaction-smoke.cjs`: SHA256 `97264051B28D5A96DCCA7FAC85BAA514D4AD5F01DBDC97D8530AA2C322EDCB61`.
- `scripts/local-saved-storage-check.cjs`: SHA256 `4F1573348B0EE4A88E16E1ECCDC0068FB1445D3D1962ECEBFD6DBC2745976CA3`.
- Screenshot SHA256, `ckb-320x640/profile-read-error.png`: `4FA37D61D68C64072DB8B5472817528310323A013AB7658A367136A833D5A2B3`; `en-390x844/post-read-error.png`: `95D10A4E2C7D64626C4F1CFAD0FFB6B04F2A37EF98AA5A92519A81230E455E83`.
- Normal entry: `entry-b90fcb37e7e0d6878625e3fb46743f62.js`, 8,187,116 bytes, SHA256 `65E2B1BB55F4FA3C439763D9188FAD000F6CFA67F240554ABE980428A56958E1`.
- Repository HEAD remains `69f658380854e2dad909d1345e044c22c5ed9fb8`. Existing unrelated worktree changes are retained. Backend paths `supabase` and `apps/web/app/api`, plus the next package's `lib/events/localRsvps.ts`, have no changes in git status. Scoped diff whitespace check PASS.
- Existing local server `http://127.0.0.1:8098/welcome` returns HTTP 200, PID 18836. Test servers 8094/8095 are closed. No new publication or native build order.

## Remaining Boundaries

- Queueing is within one JavaScript runtime, not an atomic cross-tab/device/process transaction. A write already accepted for the initiating owner can finish after departure; its UI callbacks are suppressed.
- Retry intent is memory-only within the mounted controller. No durable draft, retention, encrypted store or repair/export UI was added. Corrupt data remain untouched until explicitly repaired elsewhere.
- Legacy ownerless rows remain invisible; earlier wrong-profile IDs cannot reliably reveal the originally intended profile. Any historical correction requires verified source data, not a blind migration.
- Live saves still have separate transport/UI confirmation and lifecycle work. The live-mode Saved collection still reads the live source only; combining local preview bookmarks into it requires an explicit visibility and routing contract. No cloud synchronization of local bookmarks is claimed.
- Existing live PostCard save also has an early-return pending-state gap when profile identity is unavailable, plus separate late-response/confirmation work. This is recorded for the live bookmark package, not silently covered by the local-store results.
- Local profile/person aliases use shared numeric identity rules; profile/person entity-type merging is not silently introduced. Existing privacy/visibility filters remain.
- Older generic feedback colors/icons, compact Feed/profile layout issues, approved Dating/admin design, other lifecycles, staging, providers and physical/native tests remain open.
- Next isolated confirmed issue: `lib/events/localRsvps.ts` treats corrupted JSON as no RSVP and overwrites it on save. Probe: `{isolated:true,network:false,before:null,writes:1,corruptOriginalPreserved:false}`. That file is untouched; address its persistence and consumers in the next bounded package.
- No backend/SQL/RLS/RPC, provider/auth/admin settings, real user data, commit/push, publication or native build order was changed.

This package does not establish that the whole app is finished or ready for publication.

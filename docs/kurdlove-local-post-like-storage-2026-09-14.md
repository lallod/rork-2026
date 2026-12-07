# KurdLove: local post-like storage, package 25

Date: 2026-09-14. Status: package 25 implemented and locally verified; not whole-app, staging or native acceptance.

## Scope

Only local post reactions and their read-error presentation in PostCard/Profile. No backend, Supabase policies, account/security settings, real content, commit, push or publication changes.

## Confirmed Finding And Fix

- The previous reader converted malformed JSON/non-array values into an empty list and silently filtered invalid rows. A subsequent save could overwrite those bytes and remove another owner's data.
- Reads now distinguish missing storage from damaged storage. Invalid shapes, duplicate owner/post pairs, invalid known fields and failed reads reject without writes. Existing unknown metadata and nonempty future reaction strings remain intact.
- Every post/account mutation shares one in-runtime queue for the common AsyncStorage key. Queued reads await already-accepted writes; rejection does not poison subsequent operations.
- Input validation happens before I/O. Repeated desired-state writes replace the exact pair, preserve other rows/order/metadata, and normalize an unlike to a null reaction.
- An ambiguous setItem failure is not automatically replayed or rolled back. A later read can establish what was persisted.
- PostCard blocks reactions until local state is loaded and retains previously confirmed state when a read fails. Feed and Profile provide translated error states and 48px retry targets; no reset/delete-storage shortcut is offered.

## Final Verification

- 77/77 actual-source local storage/UI handler tests passed, including malformed data, metadata, concurrent operations, queue recovery and failure-before/after-persistence.
- 116/116 existing actual-source post-reaction tests passed.
- Final-source browser matrix: **24/24 PASS**. Four explicitly selected scenarios in each of en/ckb 390x844, en 360x640, en/ckb 320x640 and en 1280x900. Each invocation leaves 103/107 scenarios unselected; this is not the entire interaction suite.
- Scenarios cover ordinary reactions/counts, write failure preserving confirmed UI, corrupt JSON/invalid foreign-owner rows preserved through feed/profile retry, and inline-comment regression. Each storage scenario requires isolated local fixtures. Profile error text has asserted margins/centering and the feed retry target measures at least 48x48.
- Screenshots inspected at 390px and 320px in English/Sorani. Storage-error text, retry actions and RTL placement fit; the separate pre-existing profile-header overlap remains documented below.
- Final normal export passed with auth required and demo/E2E access disabled; no upload/publication. **71/71 explicitly selected signed-out routes PASS** on that export.
- **97/97 default local master stages PASS**, with 34 other stages unrun by the runner. Completed `2026-09-14T06:28:28.907Z`; evidence `tmp/master-scan/2026-09-14T06-22-35-759Z-f00a7bb0/results.json` has `completed: true`. This includes the new storage stage, existing reaction/comment/account suites, final TypeScript/lint, source contracts and artifact checks. Target/network/native-device checks outside that scope are not claimed.
- The `agent-browser` executable was unavailable; browser verification used the repository's existing Playwright harness. No new dependency was installed.
- First browser matrix passed 24/24 cases, but visual inspection found the new profile error needed horizontal padding/centered wrapping at 320px. That presentation was corrected, a layout assertion added, then a fresh fixture build and all 24 cases rerun. Only the final matrix above is final evidence.
- TypeScript, Expo lint, implementation integrity, package-script integrity and Sorani checks passed before final export. A mistyped direct integrity-script invocation failed with a missing-file error; the actual `pnpm scripts:check` command then passed (292 scripts/10 packages).
- Sorani inventory: 3,089 active user-visible sources, 412 dynamically covered source patterns, 0 missing. Twelve font-contract cases pass. These automated results are not human translation or native-shaping acceptance.
- Normal artifact secret scan has no findings, with `knownSecretValuesChecked: 0`. It does not prove every possible secret, native binary, runtime injection or Git-history boundary safe. Sentry organization/project remain unconfigured; auto-upload was disabled, not provisioned by this change.

## Final Fixture / Source Evidence

- Fixture entry `entry-7c9058fd9024901a47fb32dc1c17b466.js`, 8,173,966 bytes, SHA256 `7E2E22F7EA4AD5E1F3B3DF930E45DCB6A3D8951765CECED3371669082EAFBEF5`.
- Normal entry `entry-adbb4e8dbc050b3bffc39f7f503c294c.js`, 8,175,299 bytes, SHA256 `D2DC357CDCF1F8F0BC98D6E662B0311518E94CB9D7FCA005B7CC4DC727844FFC`.
- `lib/feed/localLikes.ts`: `076D3C2EE6DB72A20671114DA68B88772762A10C5DAC8E803396B34FF663C676`.
- `components/PostCard.tsx`: `F4BF3A91049101973A82D4294392939BBC758625166E895044601A15ED514D72`.
- `app/(tabs)/profile/index.tsx`: `61779FCBE9F80C56A1A15CFF75602BDFE3AA4D788C878C861024ECB65F3E9C87`.
- `scripts/local-post-like-storage-check.cjs` (repository root): `A456AB613002805286AB6F3B4AF610B4E9746658A0EF43D4F91A827077FCD379`.
- `expo/scripts/web-interaction-smoke.cjs`: `CE6470E7407AE6BE3FF5E7C5330EC65ACFDB9DA917F9E83FA29CDC836B188CD8`.
- Screenshots: `expo/.tmp/local-post-like-storage/<language>-<width>x<height>/feed-read-error.png` and `profile-read-error.png`; previous reaction regression evidence remains in `expo/.tmp/post-reaction-safety/`.
- Final English 320px profile-error screenshot SHA256: `E548420BD428598AF9D709AA7373C27013A9F672E98CFD884D5ED728FC21D3A2`; Sorani 320px: `3B00FE67781D0A69CFF788F39116FAC4AC8B72B47DA30A5DFF4EFDA48EA25AC7`.
- Final source hashes matched the recorded build inputs. Backend paths remain unchanged; HEAD remains `69f658380854e2dad909d1345e044c22c5ed9fb8`. No commit/push/deployment/native build order occurred. Existing Metro PID 18836 remains on 127.0.0.1:8098 (`/welcome` HTTP 200); temporary 8094/8095 servers are closed. Scoped diff/new-file whitespace checks pass.

## Boundaries / Remaining Work

- The queue covers this JavaScript runtime, not transactions across browser tabs, devices or separate app processes. AsyncStorage has no cross-runtime compare-and-swap here.
- Corrupt data are preserved, not automatically repaired. A future recovery/export workflow needs its own ownership and retention design.
- Previously queued intent retains its original owner; account departures suppress UI callbacks but do not cancel an already accepted local write.
- Local story/comment likes, saved items and broader local storage are not covered by this package.
- Actual-source isolated probes confirmed both `localStoryLikes.ts` and `localCommentLikes.ts` overwrite `{broken` on the next save. These are next, with consumer read-error handling included; no real storage was touched.
- Visual inspection also found an existing Profile-header overlap at 320px (brand/name/create action). This is a separate P04/U05 design item, not resolved by the local reaction error padding.
- AI reaction vocabulary, aggregate counts, generic error-dialog severity, broader account-scoped readers, design work and staging/native/physical acceptance remain open as listed in the main plans.

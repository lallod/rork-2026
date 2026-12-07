# KurdLove: local comment-list storage, package 27

Date: 2026-09-15. Status: implemented and locally verified on the final source. Not whole-app, staging or native acceptance.

## Scope And Fixes

- Local comment reads no longer treat damaged JSON, invalid rows or duplicate IDs as an empty list. The complete tree is checked before mutations. Invalid original bytes are preserved, including invalid rows belonging to other owners/posts.
- One queue serializes reads and writes to the shared key within this JavaScript runtime. Unknown metadata and unrelated rows are retained. No automatic repair, row cleanup, rollback or write replay occurs.
- New submissions validate identity, body and shape before I/O and snapshot the input before queuing. Reusing an ID with another owner/post/body fails; retrying the same logical ID is read-only once it exists. Two deliberately separate comments with the same body are no longer silently merged.
- The overly broad mention filter is removed: a short real reply such as `@Member thank you` is no longer hidden. The existing QA-artifact visibility filter remains, but hidden stored rows are not deleted during unrelated mutations. A filtered new submission cannot be reported as saved.
- Deletion requires an explicit owner and the correct post. Only locally created comment IDs can be removed. Deleting a parent promotes its existing replies instead of deleting other people's comments. Repeating an already-confirmed deletion is a no-write no-op.
- CommentsThread keeps a stable local comment ID for retries of the unchanged draft, including a close during post-confirmation cache work. Confirmations are checked before success; separate cache/invalidation failures do not masquerade as write failures. Account/departure guards remain in place.
- Local comment totals come from the confirmed shared query rather than an additional optimistic delta, avoiding double counting during retries. Feed retains its previous confirmed total on read failure and displays an unknown count instead of inventing a zero.
- Feed, inline comments and the report form pass query cancellation to the reader. Report read errors no longer look like missing content, have a 48x48 retry control, keep form input and prevent submission until the target can be checked. Existing English/Sorani messages are reused.

## Verification

- 123/123 new actual-source isolated storage, query and handler cases PASS. Includes corrupt/foreign rows, nested duplicates, metadata, repeated bodies, owner/post conflicts, parent/reply deletion, concurrent operations, mutable caller input, aborted reads, before/after-write failures, same-ID retries, wrong confirmations, synchronous/asynchronous cache failures, closing during confirmation and the complete translatable report heading.
- Prior synthetic-comment handler suite: 116/116 PASS. The local count assertion now expects query-derived totals, while live mutations retain their existing callback contract.
- Final-source TypeScript, Expo lint, implementation integrity and package-script integrity PASS (294 scripts across 10 packages).
- Sorani coverage: 3,091 active user-visible sources, 413 dynamically covered source patterns, 0 missing; 12 font-contract checks PASS. Not human translation or native text-shaping acceptance.
- Browser verification uses the existing repository Playwright harness because `agent-browser` is unavailable. All new scenarios require isolated local fixtures, never real account writes.
- Final language-corrected browser matrix: **24/24 PASS**, four selected scenarios in en/ckb 390x844, en/ckb 320x640, en 360x640 and en 1280x900. Each invocation leaves 106/110 scenarios unselected. Covers read retry, write failures, byte-preserved corruption, lost add/delete acknowledgements, deliberate identical comments, retained input, reload persistence, report retry/disabled submit and the exact Sorani heading. No page exceptions in the new scenarios. Fresh normal export and **71/71 signed-out routes PASS** with authentication required and demo/E2E access disabled.
- Final default local master scan: **99/99 PASS**, completed `2026-09-15T12:54:25.019Z`; `completed: true`. Evidence: `tmp/master-scan/2026-09-15T12-48-56-997Z-ed95322f/results.json`. Its 34 other stages were not run by this invocation; the focused browser matrix and route checks above were run separately. This is not authenticated staging, native or physical acceptance.
- Normal-artifact secret scan PASS with matching public Supabase project/origin and no pattern findings. `knownSecretValuesChecked: 0`; this does not prove absence of every credential or inspect Git history, native binaries or runtime data flow. Sentry organization/project remain unconfigured; automatic upload was disabled for the local export, not provisioned.
- Visual review found an untranslated `comment` fragment in the Sorani report heading despite passing catalog coverage. The heading now goes to localization as one complete phrase, with an exact Sorani browser assertion. Earlier captures/matrices are preliminary; only the language-corrected final run counts as final-source evidence. Earlier cache-invalidation and close-during-confirmation refinements were also followed by fresh exports, not assumed covered by stale bundles.

## Evidence

- Browser screenshots: `expo/.tmp/local-comment-storage/<language>-<width>x<height>/corruption-preserves-draft.png`, `confirmed-retry.png`, `report-read-error.png`, `report-read-recovered.png`. Ignored local evidence, not automatically part of Git.
- Final fixture: `entry-e556c2a722d0a8d3fd891805d784f03c.js`, 8,180,272 bytes, SHA256 `483F2EEB14024F4CEF88729C4C92F26A7D6087E54215B8E12778D29F04C1B274`.
- Final normal build: `entry-0a30db912f5006591e5994143b9c451a.js`, 8,181,605 bytes, SHA256 `74E81ED54EE343FCCD96BFDFDC4D08AE34F4C1629635B88117FB88D6F5363881`. Export PASS with auth required and demo/E2E access disabled.
- Source hashes (SHA256): `localComments.ts` = `B3713BFADE5142D87C7A52C2BDB5261224D3176B359AFA3266DEBA45E1993203`; `CommentsSheet.tsx` = `E7EA4A24490B1487AA499208C3F18D9A267A21589EC0FC42CC7C794053AFAB47`; `PostCard.tsx` = `55CD3655635394A52291FDA48D4A6CDB34119E5C657697AB7C96F054E78FD9A4`; `report.tsx` = `B9171ACF87429950089F77EA0F2952EDA09EEE1025F42230A0929111CCD39DB5`.
- Test hashes: root `scripts/local-comment-storage-check.cjs` = `371A669E56B00D55DB7A46DEEE30ED463DEDFA282BA02FE2B64EFA1BC39458C2`; Expo `scripts/web-interaction-smoke.cjs` = `A02D7E3E4CC7D1B7A0CFCB64E226454924860A6FFA4636447AE83A9F71F49CB9`.
- Final Sorani 320px report-error screenshot SHA256: `FB0EFB9546A1FDD98CA33817B0DFC257C004672FBD355ADB06E0B3259F25F611`; confirmed retry screenshot: `62E1DB3EC405986D8B449DA61364BD9CD883820A99E46D68F1860D2E8D284F2E`. English and Sorani mobile screenshots were visually inspected; the joined report title fits and is translated. The separate crowded Feed header remains open.
- Final repository/server state: HEAD remains `69f658380854e2dad909d1345e044c22c5ed9fb8`; existing unrelated worktree changes are preserved. No changes under `supabase`, `apps/web/app/api` or the next-package `localSaved.ts`. All six source/test hashes above were rechecked unchanged after verification. Existing development server `http://127.0.0.1:8098` responds HTTP 200, PID 18836; temporary 8094/8095 listeners are closed.

## Remaining Boundaries

- Queuing is in-runtime only, not an atomic cross-tab/device/process transaction. Leaving a view suppresses its callbacks but does not cancel an already accepted write owned by the initiating account.
- Retry identity and drafts are retained only within the mounted thread. Durable comment draft recovery after process death/account remount, encrypted retention and repair/export UI remain separate work.
- Invalid local data are preserved, not automatically repaired. Retry succeeds after externally correcting the invalid data; no destructive reset button was added.
- The shared local store/query remains device-local and multi-actor, with existing public-profile visibility filtering. This is not a new server access-control guarantee.
- Nested reply presentation, seeded/global count contracts, other local read lifecycles, AI reaction vocabulary, profile/Feed compact-layout issues, generic alert severity, approved Dating/admin polish and staging/native/physical acceptance remain open.
- The confirmed-delete notice still uses the shared red error color. This existing semantic feedback issue is recorded under P04/U03 with the final Sorani 320px screenshot, separate from persistence correctness.
- Next confirmed storage issue is `lib/social/localSaved.ts`: malformed JSON still becomes an empty list before toggle overwrites it. Actual-source isolated probe: `{isolated:true,network:false,readLength:0,writes:1,corruptOriginalPreserved:false}`. Fix saved-item persistence and its consumers in the next bounded package, not this one.
- No backend, SQL/RLS/RPC, provider/auth/admin-account settings, real data, commit/push, publication or native build order are included.

This package is not a claim that the entire app is finished or ready for publication.

# KurdLove: account-bound AI-post comment reads

Date: 2026-09-14. Package 21. Implementation and scoped local verification complete; not release or native acceptance.

## Changes

- `fetchLivePostComments` delegates only its synthetic-post branch to a bounded reader. One actual `withPublicationAccount` scope supplies the fixed-token client for both comment RPCs, seeded engagement, public-author queries and profile-photo signing. Wrong/missing owner, sign-out/back, late results and canceled queries cannot complete as successful reads.
- Strict SQL-envelope parsing rejects malformed/non-array responses, duplicate IDs, wrong post/type/author IDs, invalid timestamps, bodies, booleans and counts. Member bodies follow the existing 1-1000 Unicode-codepoint contract. Seeded disclosure remains explicit. Sorting has an ID tie-breaker, and the merged list remains capped at 100.
- Existing engagement validation is reused with an explicit client, without opening another account scope. Missing or hidden seeded engagement removes that comment rather than inventing an unliked/zero-count result.
- Author enrichment retains active/completed/score>=70/non-synthetic/not-deleted filters. It no longer loads unused online-status settings. Photo queries run only for returned visible authors; approved primary photos are validated before signing. External media must be HTTPS without embedded credentials. Stored private-photo paths must belong to the author; signing uses the same account and a 300-second expiry. Missing author/photo is handled without inventing a profile; malformed data or signing errors reject the read.
- The inline thread and report comment lookup consume React Query cancellation signals and reject departed-screen results. Report comment identity comes from auth rather than a possibly stale loaded profile. A compact, 44x44 retry icon appears with inline load errors, including failed refresh with cached comments. Drafts remain untouched. Local loading/error presentation now uses the local query rather than the disabled live query.

The read cancellation signal prevents completion and subsequent phases; already-dispatched HTTP requests/signing calls are not physically aborted. Parallel reads are not an atomic database snapshot. Existing server visibility/RLS remains authoritative.

## Verification

- 143/143 new actual-source isolated checks PASS, using actual account capture/fixed-token transport and modeled RPC/table/storage responses. Every data request is identity-recorded. No network or real-content writes; this is not RLS or staging acceptance.
- Tests cover both exact SQL envelopes, strict rows, safe media, unknown/hidden authors, malformed signing, all six data-request phases, sign-out/back, account changes, cancellation, bounded merge, inline/report query callbacks and retry guards.
- First run: 133 PASS / 5 FAIL. All five were the test harness referring to an incorrect report query variable name. Corrected to the actual `liveCommentsQuery`; no application guard was weakened. Five additional cases brought the final isolated count to 143.
- Previous package's 116/116 comment mutation checks PASS. TypeScript and Expo lint PASS.
- Browser test development: first English run 3 PASS / 1 FAIL / 100 skipped because the test assumed pre-existing comment fixtures. Two further attempts still used an exact body-text selector, whereas React Native combines author and body in one text element. The recovered screenshot confirmed the comment was present. The test now inserts one known local owner comment and checks its exact action target plus body text. These were fixture/selector failures, not application fixes or weakened acceptance. No production record is involved.
- Final English 390x844 run: 4/4 selected scenarios PASS, 100 skipped. Sorani 390x844 and English 360x640: 2/2 each PASS, 102 skipped per run. Eight selected runs total. The six read-failure/retry and storage-write-recovery runs across the three viewports require their fixtures and cannot silently skip. The two additional English legacy scenarios cover inline opening and reporting navigation but can return early if no reportable fixture is present; they do not prove authenticated report lookup.
- The new read test asserts generic load-error feedback, 44x44 retry target, exact recovered comment, preserved draft, no document overflow and no page errors. Existing storage test exercises failed create/like/delete and explicit retry. Local fixtures only, not live Supabase, native testing or RLS acceptance.
- Screenshots: `rork-2026-main/expo/.tmp/synthetic-comment-reads/<language>-<width>x<height>/read-failure.png` and `read-recovered.png`. Inspected English 390x844 failure/recovery, Sorani 390x844 failure/recovery and English 360x640 failure. English body text is deliberately user content in the Sorani fixture. Native text shaping and keyboards are not accepted by these images.
- Repository Playwright was used because `agent-browser` is unavailable. Fixture bundle `entry-cfba9cf1c295674b40cf464cf60acef5.js`, 8,164,621 bytes; SHA256 `2DD24BFBE5C1D7015E1ECEC33C75FD91F99779DDF6A4BF7C9346E7D702B197AC`.
- Normal export PASS with demo/E2E access disabled and auth required. Bundle `entry-c139fca0312289db8d45468d7501402e.js`, 8,165,954 bytes; SHA256 `C17BE4D8AD0DB262AB81C12D4167F9EB7324C9EAEABCE1CC4C2EC34B3B69093C`. Sentry auto-upload disabled. Missing Sentry organization/project configuration is still open.
- 71/71 explicitly selected normal-build signed-out routes PASS at 390x844. This verifies public routes/auth boundaries and the route harness's error/overflow checks, not authenticated acceptance of every feature.
- `pnpm i18n:check` PASS: 3,084 active user-visible app/backend texts, 408 dynamic patterns, zero missing; twelve typography contracts pass. This is automated catalog coverage, not human/native Sorani acceptance.
- A preliminary coverage command used a nonexistent script name and did not run. The repository's actual `pnpm i18n:check` command above ran successfully; no check was removed.
- Final default master scan: 93/93 selected local stages PASS, 34 other stages unrun by the runner. Canonical evidence: `tmp/master-scan/2026-09-13T23-35-28-807Z-afe9bbbb/results.json`, `completed: true`, completed `2026-09-13T23:39:34.746Z`. This includes the new 143-case reader suite and the previous 116-case mutation suite. Separately selected browser runs above are not silently counted as execution of the runner's unselected browser stages.
- The artifact-secret check passes against the normal bundle hash recorded above, with no findings in its scanned artifacts. This does not prove native binaries, Git history, image/font metadata, runtime injection, arbitrary obfuscation, endpoint data flow or credential validity.
- Existing Metro on `127.0.0.1:8098`, PID 18836, still serves `/welcome` with HTTP 200. Test ports 8094/8095 have no listeners. No replacement server was started.

## Boundaries and next work

1. Regular Supabase post-comment reads remain on the older global-client path. An isolated actual-source probe requested owner A while current account was B and received one comment with B's `liked: true`; zero writes. This proves missing client account binding, not a live RLS exploit. Regular-post reads and their enrichment/reaction validation are next. Legacy HTTP reads and regular-post writes still need separate scope checks.
2. The existing AI-comment create RPC has no idempotency argument. An explicit repeat after a committed-but-lost response can duplicate content. Server contract/reconciliation review remains separate; no guessed migration was added.
3. Local comment parsing still accepts/discards data permissively and performs whole-list writes. Retention, deduplication, multi-runtime concurrency and durable private recovery remain open.
4. Listing limits are retained, not replaced with pagination. General synthetic activity/profile listing, cross-client updates, hidden-parent behavior and server visibility contracts need their own checks.
5. App/admin design work, compact profile-error placement, human/native Sorani shaping, Sentry setup, provider/staging acceptance and physical iOS/Android tests remain open in the main plan.

SQL contracts were read locally from `202608150011_disclosed_ai_public_activity.sql`, `202608290003_real_comments_on_disclosed_ai_posts.sql` and `202608290005_real_interactions_on_disclosed_ai_content.sql`. No backend, SQL, RLS, RPC, provider, admin-account or security-setting change. No commit, push, deployment, native build order or real-content mutation. Existing user changes are preserved.

## Source identity

HEAD remains `69f658380854e2dad909d1345e044c22c5ed9fb8`. Backend paths `supabase` and `apps/web/app/api` have no changes. The large pre-existing dirty worktree is preserved.

| File | SHA256 |
| --- | --- |
| `expo/lib/api/syntheticComments.ts` | `EA8E68BFE2003EBB0C5CAD1ED23924BD3FFB420A00D656AC2CBEE0373C8B55C5` |
| `expo/lib/api/syntheticInteractions.ts` | `0307533BA2168FD7F704052303299BE52E9531FDA17385B7EFA60C9A71F0DB2E` |
| `expo/lib/api/social.ts` | `6325A156813BC1EE7EDA2AB2D2143C7885DF3400563E1750A7BE33DABEFD66F9` |
| `expo/components/CommentsSheet.tsx` | `F30D437A6FA62E486EABA85FA962624DCF458AFD0DB984EDAE32FB12404586B5` |
| `expo/app/report.tsx` | `0DB23E7EB922DA0FB4DF4A47A793FD19245326C3320DE41B0E674DD8D39EF385` |
| `scripts/synthetic-comment-read-check.cjs` | `F3C09D133D3DEB3B86F288828D59E03413421828757DA4233BF6D94C86EB8B3E` |

Expo file paths in the table are under `rork-2026-main/`.

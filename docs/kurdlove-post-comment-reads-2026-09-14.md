# KurdLove: account-bound regular-post comment reads

Date: 2026-09-14. Package 22. Implementation and scoped local verification complete; not release, staging or native acceptance.

## Changes

- The regular Supabase branch of `fetchLivePostComments` now delegates to `fetchSupabasePostComments`, requiring the initiating account. One actual fixed-token account scope covers comment rows, public authors, profile photos, signing and reaction pages. Missing/wrong account, account departure, sign-out/back and canceled queries reject instead of returning another account's data.
- Strict row validation checks requested post/author IDs, unique comment IDs, approved/not-deleted status, timestamps and nonempty bodies within a 1000-Unicode-codepoint read bound, matching the AI reader. The input's existing `maxLength={1000}` is unchanged. The existing 100-comment list limit remains, with stable creation-time/ID ordering.
- The prior AI-comment author reader is extracted unchanged into `commentAuthors.ts` and reused. Visibility filters stay active/completed/score>=70/non-synthetic/not-deleted. Regular comments now receive approved primary avatars instead of always receiving an empty avatar. Hidden/missing authors are omitted before reactions; invalid author/photo projections do not reach signing. HTTPS media and author-owned private paths are validated, with the same account used for 300-second signing.
- Reaction rows are validated against visible comment IDs and unique comment/user pairs. Exact row counts, deterministic ordering and 500-row pages prevent a truncated response from being presented as complete. Changed totals, duplicate rows, incomplete pages and invalid counts reject the read. A 10,000-row safety bound prevents unbounded work; exceeding it shows the existing retryable load error rather than a false total.
- Existing inline/report query cancellation guards and draft-preserving retry presentation apply to this regular reader. No layout, backend or mutation implementation changes were made in this package.
- The actual-source test harness now models exact counts before range slicing and shares the actual account-capture fixture across AI and regular reads. Existing reader tests explicitly provide their expected owner. No guard or test was removed.

Cancellation prevents a successful result and subsequent phases; it does not physically abort already-dispatched HTTP calls. Multi-request reads are not an atomic database snapshot. A changing dataset with unchanged total is not fully detectable. Server visibility/RLS remains authoritative.

## Verification

- Before fix: an isolated actual-source probe requested owner A while current account was B and returned B's liked state. Zero network writes. This establishes missing client account binding, not a live RLS exploit.
- New isolated suite: initial 115/115 PASS, then three boundary/visibility cases added; final standalone 118/118 PASS. This uses actual source/account capture/fixed-token transport with modeled tables and signing, not PostgreSQL/RLS.
- Cases cover wrong/missing owner, departure/cancellation in all five phases, sign-out/back, invalid comments/authors/photos/signing/reactions, hidden authors, Unicode limits, pagination/truncation/changed totals/duplicates and exact 500/10,000-row boundaries. All successful data requests use the same recorded account identity.
- Existing AI reader suite: 143/143 PASS after the shared-author extraction. Existing community comment suite: 14/14 PASS. TypeScript, Expo lint and implementation-integrity checks PASS. Scoped whitespace check PASS.
- Existing AI mutation suite: 116/116 PASS. `pnpm i18n:check` PASS: 3,084 active user-visible app/backend texts, 408 dynamic patterns, zero missing; twelve typography contracts pass. Automated coverage does not establish human/native Sorani acceptance.
- First browser invocation used the incorrect access-mode value `fixture` instead of the runner's required `local`. Export completed, but both selected scenarios rejected the mode before testing the app (0 PASS / 2 FAIL / 102 skipped). The corrected local-mode runs below pass; no acceptance check was weakened.
- Final browser checks: six selected scenarios PASS, two each on English 390x844, Sorani 390x844 and English 360x640. Each invocation has 102 unselected scenarios. Both selected scenarios require fixtures and cannot silently skip. Tests assert retry target >=44x44, recovered comment, preserved draft, failed create/like/delete recovery, no horizontal document overflow and no page errors. They use local fixture storage, not live Supabase or authenticated native acceptance of the new reader. Repository Playwright was used because `agent-browser` is unavailable.
- Screenshots remain under `rork-2026-main/expo/.tmp/synthetic-comment-reads/<language>-<width>x<height>/`. Visually inspected this package's English 390x844 recovered state, Sorani 390x844 failure and English 360x640 failure. These are browser captures, not physical-device text-shaping/keyboard acceptance.
- Fixture export: `entry-bce3190a841ea6f31c16e33805ee211a.js`, 8,166,633 bytes, SHA256 `F12B4033BEBA0A393BEE6CB195423186E112D34ADC48BC5E2E59BD1D9798A6CD`.
- Final normal export PASS with demo/E2E access disabled, auth required and Sentry auto-upload disabled. Bundle `entry-061d4ed05a65b43fe95794f4f534fdf3.js`, 8,167,966 bytes, SHA256 `C29EB0C62F1A03D8A8C83C782303E4E5607DA4862D34AF357C001DF4E32CC25C`. Missing Sentry organization/project remains open.
- The artifact-secret stage passes against this normal export with no findings in its scanned artifacts. Zero configured known secret values were checked. This is a scoped pattern/decoded-string scan, not proof about native binaries, Git history, image/font metadata, runtime injection, arbitrary obfuscation or credential validity.
- 71/71 explicitly selected signed-out normal-build routes PASS at 390x844. This covers public/auth route checks and the harness's error/overflow assertions, not authenticated acceptance of all features.
- First master scan: 92 PASS / 2 ERROR. Two outdated literal guards were responsible: `supabase_live_surface` expected the old reader inside `social.ts`, and `performance_contract` expected its moved limit there. Guards now check the actual delegate, account-bound reader, author visibility and comment/reaction bounds in the new modules. Both corrected checks pass standalone. The first run is retained under `tmp/master-scan/2026-09-14T00-03-28-020Z-094a86e3/`.
- Final complete rerun: **94/94 selected local stages PASS**, **34 other stages unrun by the runner**, `completed: true`, completed `2026-09-14T00:12:39.33Z`. Evidence: `tmp/master-scan/2026-09-14T00-08-14-501Z-e49814ae/results.json`. The new 118-case suite, prior comment suites, typecheck/lint and both corrected guards pass in that run. The six separately selected browser scenarios and 71 routes above do not mean the runner's unselected browser stages ran.
- Existing Metro remains on `127.0.0.1:8098`, PID 18836; `/welcome` returns HTTP 200. Test ports 8094/8095 have no listeners. No replacement long-running server was started.

## Remaining Work

1. Regular comment mutations still ignore the initiating account. A separate isolated actual-source probe requested B while current account was A; creation used A. One modeled fixture write, zero network writes. Create/delete/like account binding and acknowledgement/retry semantics are the next bounded package; this is not a live RLS exploit.
2. Local SQL defines `post_comment_reactions_manage_own` as `FOR ALL` with `user_id = auth.uid()`. No broader SELECT policy was found in the checked migration tree. The displayed reaction count therefore counts rows visible to the current account, not a proven global total. Pagination corrects truncation only, not RLS-limited aggregation. A safe aggregate server contract requires separate backend/staging review; no RLS weakening or guessed migration was applied.
3. Comment lists still stop at 100. Reaction paging is bounded at 10,000 rows. Cross-client snapshots, hidden-parent races and full comment pagination remain separate work.
4. AI comment creation has no server idempotency argument; lost acknowledgements and explicit resubmission remain unresolved. Local whole-list storage, retention, duplicate handling and durable private recovery remain open.
5. Legacy HTTP paths, remaining account lifecycles, app/admin polish, compact profile-error placement, human/native Sorani shaping, Sentry/provider setup and staging/native/physical-device acceptance remain open in the main plan.

SQL read locally: `202606260001_initial_platform.sql` (comments), `202606270002_master_data_gaps.sql` (reaction table/owner policy), and related comment visibility/write-guard migrations. No backend, SQL, RLS, RPC, provider, admin-account or security-setting changes. No commit, push, deployment, native build order or real-content mutation. Existing dirty worktree changes are preserved.

## Source Identity

HEAD: `69f658380854e2dad909d1345e044c22c5ed9fb8`. Backend paths `supabase` and `apps/web/app/api` remain unchanged. Artifact identities and runtime state are recorded above; existing user changes are preserved.

| File | SHA256 |
| --- | --- |
| `rork-2026-main/expo/lib/api/postComments.ts` | `E22720550D2E49520CC5DE99C8EC77EFFE4494BBC9A90E3CB6C3BEBABE14F3A8` |
| `rork-2026-main/expo/lib/api/commentAuthors.ts` | `64BFCF91D7F1E28E81AB703AE2646F642186E54584194C617AD2CDCB2598864C` |
| `rork-2026-main/expo/lib/api/syntheticComments.ts` | `38A8603C7A388F50F142F4AC7FDC3842D870EDF3F4ACBFF8742548E714930CA6` |
| `rork-2026-main/expo/lib/api/social.ts` | `E472F5E1A9F96392CD820947EE26A391FBAC99E6C55B24899B6035DA05CD55F5` |
| `scripts/post-comment-read-check.cjs` | `75E1A69C93F245B4E986872F184EB3F063BD88B8661A56FE3372E9235BBA348F` |
| `scripts/synthetic-comment-read-check.cjs` | `7B01AEAC4C15631D5ABD343ED1DAA430354CF55F0F48908ABC94B84BF2868474` |

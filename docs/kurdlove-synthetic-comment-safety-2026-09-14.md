# KurdLove: real comments under AI posts

Date: 2026-09-14. Package 20. Locally verified within the scope below, not release approval.

## Scope and implementation

- Real-member create/delete/reaction calls under disclosed AI posts now require the initiating account and use the existing fixed-token `withPublicationAccount` client. Account changes, sign-out/back and late acknowledgements are rejected. Listeners are disposed, and mutations are not automatically retried.
- Create acknowledgements require a real UUID, the requested post, initiating author, exact trimmed body, zero likes, `liked: false` and a parseable timestamp. The 1-1000 character limit counts Unicode code points, matching the existing SQL character-length rule. The new validation text has a Sorani catalog entry.
- Delete still requires exact `true`. Reaction acknowledgements require the requested boolean and a nonnegative safe-integer count. The existing reaction RPC returns no comment/post IDs, so response identity beyond the account-bound request cannot be independently verified without a server contract change.
- The shared inline comment thread remounts when account/post/source changes. Supabase identity comes from auth state, and stale loaded profiles cannot submit. Immediate locks cover sending, liking and deletion; delayed completion, query cancellation and stale confirmation callbacks cannot mutate a departed thread.
- Sending retains text/reply until confirmation. Likes and deletion update only after persistence. Refetch errors do not roll back a confirmed create/delete. Query cancellation prevents already-running comment reads from overwriting the immediate confirmed cache update; this is not a cross-client consistency guarantee.
- Removing the action menu on dismissal prevents its empty selection from briefly rendering the default report option during the closing transition.

SQL contracts were read from `supabase/migrations/202608290003_real_comments_on_disclosed_ai_posts.sql`. No SQL/RPC/RLS, backend, provider, admin-account or security-setting change. Seeded AI comments remain undeletable by ordinary members. No real-content writes, publishing, native build order, commit or push.

## Verification

- 116/116 actual-source isolated checks PASS. Includes all three RPCs, actual account-scope/fixed-token transport, invalid payloads, account races, draft preservation, duplicate starts and live/local callbacks. Dependencies are isolated; no network or database writes and no RLS proof.
- The initial checks reproduced unbound requests and accepted malformed acknowledgements. Initial fixed-transport create cases also encountered a fixture missing `getUser`; those failures are not counted as distinct app defects. The fixed synthetic branch no longer invokes the unrelated mutable-global current-user read.
- 12/12 final-source browser scenarios PASS: four each at English 390x844, Sorani 390x844 and English 360x640. Each run leaves 99 other scenarios unrun. Coverage: inline opening/closing, reporting navigation, owner deletion and failed create/like/delete with preservation and explicit retry. Exact Sorani error text, stored data, no duplicate inserted comment, no document overflow and no page errors are asserted in the combined recovery scenario. These use local fixtures, not real Supabase mutations.
- Screenshots are under `rork-2026-main/expo/.tmp/synthetic-comment-safety/<language>-<width>x<height>/`: draft/like/delete preservation. Inspected the final English 390x844 delete screenshot, Sorani draft screenshot and English 360x640 delete screenshot. The pre-fix English delete screenshot revealed the closing-menu report-label flash; the final screenshot no longer has that menu. Small-screen error text is visible; native keyboards, VoiceOver/TalkBack and all final images were not exhaustively inspected. Fixture images can still be loading when an early screenshot is taken.
- The repository Playwright harness was used because `agent-browser` is not available. Final fixture bundle: `entry-4d7aed1699c87842f9e73c26249ae40d.js`, 8,159,979 bytes, SHA256 `EBB7995DBE1CA49A293D273723001E8F158B906C90470919C8C1E77798E576D8`.
- Normal export PASS with demo/E2E access disabled and auth required. Bundle: `entry-25cfefb9b4dd3592c708c3f32ada4051.js`, 8,161,312 bytes, SHA256 `2280633A9E679D87C633F08D61AFD210F9DE3941D377F043368E2344080DF118`. No publishing or Sentry upload. Sentry organization/project configuration remains open.
- 71/71 explicitly selected signed-out normal-build routes PASS at 390x844, zero page errors and horizontal document overflow. These validate route/auth gates, not authenticated acceptance of every feature.
- Final default master scan: completed, **92/92 PASS**, **34 other stages unrun**, no non-PASS results. Evidence: `tmp/master-scan/2026-09-13T23-07-35-693Z-2ebcc96b/results.json`; completed 2026-09-13 23:11:28 UTC (September 14 in Oslo). No target/write flags. Includes TypeScript, Expo lint, 76-function Supabase surface check, implementation checks, prior activity/profile checks and existing real-comment API tests. Native readiness source checks are not device testing.
- Sorani coverage PASS: 3,084 active app/backend source texts, 407 dynamic patterns, zero missing. This is catalog coverage, not human/native translation acceptance.
- Normal-artifact pattern check PASS, expected project present. Zero known secret values were configured for comparison; this is not a complete secret/data-flow audit.
- First master scan: 90 PASS / 2 ERROR, with 34 other stages unrun; `tmp/master-scan/2026-09-13T22-56-25-654Z-c492e786/results.json`. It found the new validation string missing Sorani and ran its artifact check while the browser export was rewriting `dist` (zero JavaScript files). Translation was added; the entire scan was rerun successfully against the completed normal build, without weakening either check.

## Remaining work

1. Comment-list reads are a separate unresolved boundary. An isolated actual-source probe with requested owner A/current owner B and `beta_synthetic_post_comments: [{}]` returned `[]` after dispatching both list RPCs. Expected-owner reads, strict list parsing and account-safe author/media enrichment are next. No live cross-account/RLS exploit was performed or established.
2. AI-comment creation has no client action-ID/idempotency argument in the existing RPC. A lost acknowledgement can follow a committed insert; explicitly sending again, reopening or restarting may duplicate it. This package does not claim durable reconciliation or exactly-once submission. That contract needs separate review, not a guessed database change.
3. Real-post/legacy HTTP helpers, generic synthetic listings and other feed/post callbacks still require their own transport/lifecycle checks. Native focus/backgrounding, process death, cross-client query updates and physical accessibility remain unverified.
4. Local comment stores retain their older permissive parsing, whole-list writes, deduplication and retention semantics. Shared local storage, multi-runtime writes, private durable recovery and final data-retention contracts remain open.
5. Existing P01/R01/R08 boundaries, compact profile error placement, approved Dating design, other app/admin polish, Sentry provider configuration and staging/native acceptance are not closed.

The existing large dirty worktree is preserved. This report is not a claim that the entire application is finished.

## Source identity

HEAD remains `69f658380854e2dad909d1345e044c22c5ed9fb8`.

Existing Metro 8098 (PID 18836) remains running; `/welcome` returned HTTP 200. Temporary test ports 8094/8095 are closed. Backend paths `supabase` and `apps/web/app/api` have no tracked/untracked changes; scoped whitespace checks pass.

| File | SHA256 |
| --- | --- |
| `rork-2026-main/expo/lib/api/social.ts` | `E580536214E969B1AF407992E798B99A7026265413D53606113715C06E6C7391` |
| `rork-2026-main/expo/components/CommentsSheet.tsx` | `84F6D0240C0925C3677483307548AA35E56A54ABEF0733B33FF0F4A89A009B13` |
| `rork-2026-main/expo/lib/i18n/soraniManual.ts` | `89F5FCCA9BFB7C7B658E0E3D01762F6093D426AECD882A6900D1B32D0BA0B95E` |
| `scripts/synthetic-comment-safety-check.cjs` | `F76471AA20ADFB08DA6BB22AAA6FE2156AC3FAC18376D6929C6C6DAEDB5336D8` |

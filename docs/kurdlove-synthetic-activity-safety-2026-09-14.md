# KurdLove: synthetic activity account safety

Date: 2026-09-14. Package 19. Locally verified within the scope below; not release approval.

## Scope

Expected-account transport and strict acknowledgements for the five activity interactions: like, save, hide, view and RSVP. Includes all eight application callers, the private hidden-post list, save read/modify/write, RSVP engagement refresh and story like/view callbacks.

No database, SQL/RLS/RPC, backend, provider, admin-account or security-setting changes. No real content writes, deployment, native build order, commit or push. The pre-existing dirty worktree is preserved.

## Reproduced findings

- An empty mutation response was accepted as `{ enabled: false, count: 0, reaction: null }`.
- The activity mutation helper used the mutable global Supabase client without the initiating account. Its callers could dispatch despite a different signed-in owner.
- Private engagement and hidden-ID reads were unbound. Missing save-target engagement was treated as unsaved and followed by a blind write.
- Story liking dispatched storage from a React state updater and confirmed UI/cache before persistence. Its catch callback could change a departed story, and repeated presses could overlap writes.
- A delayed viewed acknowledgement could update shared story caches after leaving the story/account.

The initial 84-case actual-source suite had 19 PASS and 65 FAIL before the fix. These are test cases, not 65 distinct defects. The final suite adds callback/lifecycle coverage.

## Implemented

1. `setSyntheticActivityInteraction` requires the initiating owner and uses the existing `withPublicationAccount` and fixed-token client. Account change/sign-out invalidates old work; listeners are disposed on all paths.
2. A successful acknowledgement must name the exact activity and interaction, match the requested boolean and normalized reaction, and contain a nonnegative safe integer count. No automatic mutation replay follows an error or malformed response.
3. Engagement parsing validates row shape, requested IDs, duplicates, booleans, reactions and counters. SQL bigint strings remain supported. Private ID-list responses must be arrays of prefixed string IDs; missing/malformed results cannot silently become an empty list.
4. Save operations keep an outer account scope across read and write, and reject an absent target. Hidden-post list reads pin both real and synthetic branches. RSVP uses an outer scope and owner-bound engagement for its subsequent detail read.
5. Story screens remount on account/mode/route changes and derive the Supabase owner from auth state rather than stale profile data. Like requests use an immediate pending reference, confirm UI/cache after persistence, and ignore stale completions. Unknown or failed initial like reads do not become a write. Viewed callbacks check both effect lifetime and account/story identity.
6. `scripts/synthetic-activity-safety-check.cjs` is included in the default master scan and the settings/account CI chain. Literal source guards were updated to require the new owner argument and account-bound hidden-post client; behavioral checks cover both.

The existing SQL contract was read in `supabase/migrations/202608290005_real_interactions_on_disclosed_ai_content.sql` (activity setter, engagement and private-ID functions). SQL was not modified or executed remotely.

## Verification

- 105/105 new actual-source transport/caller/callback checks PASS. Dependencies are isolated; no network or database writes.
- 62/62 prior synthetic-profile checks, 55/55 strict-preferences checks and 15/15 existing story API checks PASS.
- TypeScript, Expo lint, implementation integrity and 76-function Supabase surface checks PASS.
- Sorani catalog check: 3,083 active user-visible sources, zero missing; this is not native or human translation acceptance.
- 18/18 final-source focused browser scenarios PASS: six each at English 390x844, Sorani 390x844 and English 360x640. Every run leaves 96 other scenarios unrun. Exact Sorani like/unlike/error labels, persisted/reopened likes and failed-storage preservation/retry are asserted. The other scenarios cover story reply/close, report navigation, event detail actions and inline comments with local fixtures, not real backend writes.
- Final normal export and 71/71 explicitly selected signed-out routes PASS at 390x844, with zero page errors and document-width overflow. These are authentication-gate route checks, not authenticated acceptance of all features.
- Default local master scan: 91/91 PASS, 34 other stages unrun. Evidence: `tmp/master-scan/2026-09-13T22-32-29-038Z-846d68c6/results.json`. No target/write flags were used. Native readiness source checks are not native-device test results.

Browser testing uses the repository Playwright harness because `agent-browser` is unavailable. The first English run had 4 PASS / 2 FAIL: new tests assumed `aria-selected`, which this web rendering did not expose. They now assert the exact translated action label and persisted/reopened state. No app code was changed to hide the failed assertion.

The `story-like-failed.png` screenshots were inspected at all three sizes/languages under `rork-2026-main/expo/.tmp/synthetic-activity-safety/`; `story-like-confirmed.png` was also saved in each directory. The failed unlike preserves the existing filled heart. The error is visible above the composer, including the compact screen. This does not close the separate profile-error layout issue from package 18. Physical keyboards, VoiceOver/TalkBack and native accessibility-state exposure remain unverified.

Fixture bundle: `entry-fed1e365daefe5bfcf6fc7303d58e5c8.js`, 8,158,708 bytes, SHA256 `D2150EBFBA374C2A968861B30F065B6C106DA2AFCF877399AAC886C68E9D4BD2`.

## Remaining boundaries

- The generic activity engagement reader retains an optional owner for existing listing callers. Feed/story/comment listings, questions and services still require a broader account/cache audit. This package does not claim all reads are owner-bound.
- Real users' comments under AI posts use separate comment RPCs, not the synthetic activity setter. A fresh isolated probe reproduced an unbound `set_beta_synthetic_post_comment_reaction` call accepting `{}` while a different account was active. This is the next client package, including create/delete/reaction and the corresponding UI callbacks.
- Other real-content mutation helpers and the legacy HTTP paths still have separate lifecycle/account work. Story reply/delete actions and overlapping background query refreshes were not hardened in this package. Native screen focus, backgrounding, process death and accessibility remain unverified.
- An error after a server mutation may mean the state was saved but its acknowledgement/read was lost. The client does not fabricate success or automatically replay. Durable reconciliation and desired-state concurrency across multiple clients are not solved; save toggles still need a broader concurrency contract.
- Local story-like storage has its older whole-list/parser semantics; this is not the strict preferences store from package 18. Cross-screen/process writes, retention and recovery require their own audit.
- The previously documented compact-screen profile error placement, approved Dating design, remaining app/admin polish, durable private recovery and staging/provider/native acceptance remain open. R01/R08/P01 are not closed.

## Final evidence

- HEAD remains `69f658380854e2dad909d1345e044c22c5ed9fb8`; the large pre-existing worktree is uncommitted.
- Final normal export PASS with demo/E2E test access disabled and authentication required. Bundle: `entry-362d86d99b37686eb1000ae4b84c0ba1.js`, 8,160,041 bytes; SHA256 `0D515DDF39A3702A8CF39E480136CD1579ACC25410A4E0EEC20A7D4D5A6673F7`.
- Local artifact pattern scan PASS, expected project present, zero findings. No known secret values were configured for comparison; this is not a comprehensive secret/data-flow audit.
- Sentry still warns about missing organization/project configuration. This provider gate remains open.
- Signed-out route scan: 71/71 PASS. Default local master scan: completed, 91/91 PASS, 34 other stages unrun; see the evidence path above. This is not release approval.
- Temporary test port 8094 is closed. The existing Metro on 8098 (PID 18836) was left running; `/welcome` returned HTTP 200. Backend paths `supabase` and `apps/web/app/api` have no tracked/untracked changes. Scoped whitespace checks pass.

Source SHA256 values for this package:

| File | SHA256 |
| --- | --- |
| `lib/api/syntheticInteractions.ts` | `147EB14CA6214CFF2130ED98EC934D612ACDC247B3802FE00EA7EF23C0F86DF8` |
| `lib/api/social.ts` | `80C773C5B5D0726D823CE86DE9ADD6C33B1AA242E5FFA62298DB90F5409AD3D5` |
| `lib/api/events.ts` | `1598AAF921CA607AF9038BA25AA07F08DFDB2BDA05B82877B9C2A64F5EC382EA` |
| `app/story-viewer.tsx` | `3ABD3D94EF48E1F5CB33ABD5B0CD6757592C2FA8C1078E20638DD269B2EE9774` |
| `scripts/synthetic-activity-safety-check.cjs` (root) | `1244EAB4D916F57D34E18078ED8D6506CEC2CC17F0FEFD3F39884D3D9E65A1E3` |

Application paths above are relative to `rork-2026-main/expo/` unless marked root.

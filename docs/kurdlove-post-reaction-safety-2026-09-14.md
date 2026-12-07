# Post Reaction Safety: Package 24

Date: 2026-09-14. Status: locally implemented and verified within the scope below, not release approval.

## Scope

Regular Supabase post likes/reactions and the shared PostCard reaction controls for regular, AI and local posts. The existing design, seven emoji choices and touch targets are retained, with a bounded-width/wrapping popup to prevent clipping on narrow screens. No SQL, RLS, RPC, provider, admin-account or authentication-setting changes. No real content writes, commit, push, deployment or native build order.

The existing dirty worktree is retained. Starting HEAD: `69f658380854e2dad909d1345e044c22c5ed9fb8`.

## Changes

- Regular post reactions previously ignored the expected caller and used the global session. `postReactions.ts`, delegated from `social.ts`, now uses the existing fixed-token `withPublicationAccount` boundary.
- Validate the target UUID, boolean desired state and eight supported reactions (plain like plus seven emoji). Require a visible, approved, undeleted post before writing. Use the explicit post/user composite conflict key and the original owner for deletion.
- Confirm the exact owned reaction and selected type, or exact null for unlike. A lost write acknowledgement can be resolved by this read without automatically replaying the write. Recheck the post's visibility afterwards so a disappearing post is not treated as a confirmed unlike.
- PostCard uses an account/post/source keyed inner component and account-bound callbacks. Like and emoji selection share one synchronous pending lock. Confirmed state, a ref-backed count and matching feed/detail caches update only after persistence. Each cache item uses its own previous liked/reaction state, making repeated confirmations idempotent.
- Cancel affected reads before and after the mutation. Departed cards ignore responses, errors and cache updates. Failed writes preserve the existing heart, count and emoji, release the lock and show a non-technical message translated into Sorani. Background refresh errors do not undo confirmed state.

## Verification

- [x] 116/116 final-source isolated API/UI cases pass. They include account departure, sign-out/return, fixed credentials, strict rows, lost acknowledgements, repeated desired-state writes, rapid actions, stale callbacks, cache deltas and retry after failure. Five additional cases verify that post-confirmation cache/read-cancellation failures do not undo persistence.
- [x] TypeScript, Expo lint and implementation integrity pass.
- [x] Translation coverage passes: 3087 active user-visible sources, 412 dynamic coverage patterns, zero missing; 12 font contracts pass. The first run found one untranslated internal confirmation string, which was translated before the final check.
- [x] Final-source browser matrix: 14/14 selected scenarios pass. Three each at English 390x844, Sorani 390x844, English 360x640 and English 320x640; two reaction scenarios at English desktop 1280x900. Each mobile run leaves 103/106 cases unselected, desktop leaves 104/106 unselected. These are not whole-suite totals. Checks cover reaction changes without double counting, reload persistence, failed like/reaction writes preserving state, retry and inline-comment regression. Screenshots at 390/360/320 and Sorani error feedback were inspected; the final compact popup no longer clips its last target, and 320px wraps all seven choices without shrinking them.
- [x] Fresh normal web export and 71/71 explicitly selected signed-out routes pass. This verifies public/auth boundaries, not authenticated feature completeness.
- [x] Full default local master: 96/96 selected stages pass; 34 other stages are unrun by the runner. This includes the final 116 reaction cases and prior comment/account/recovery regressions. No selected stage was skipped or left running. Native/store configuration checks are not device/provider acceptance.

The first browser attempts failed in test mechanics: the long-press helper used coordinates behind the fixed bottom navigation after scrolling, and a later size assertion sampled a spring-scaled button during its settling animation. The helper now centers the actual target and checks that it is unobscured; size checks use the 44px layout box and separately wait for all seven animated choices to be visible/in bounds. Tests were not marked passed from these initial runs. The final source is rebuilt after the cache-confirmation refinement.

Visual inspection then found a real 360px defect: the last reaction target was partially clipped by the card despite fitting within the viewport. The popup now has both horizontal bounds and wraps instead of exceeding the card. The test checks hit visibility at all four target mid-edges, not merely document bounds. The pre-fix compact screenshot is retained. An initial compact run used incorrect environment-variable names and repeated 390px; it was rerun using the harness's actual viewport settings. A normal export started before the clipping fix is not used as final evidence; both fixture and normal artifacts must be rebuilt for the final source.

## Remaining Boundaries

1. These tests use isolated transport/storage and local browser fixtures, not executed PostgreSQL/RLS, authenticated staging or native devices. Client reads are not an atomic server transaction. Already-dispatched original-owner writes can commit after departure; the client cannot roll them back.
2. Global reaction totals still require a separate server aggregate contract. This patch updates the current user's known contribution, not a globally authoritative count. Multiple independent clients/cards and broader feed-cache reader isolation remain separate work.
3. Other PostCard actions such as save/share/hide are not declared fixed by the reaction callback changes. Legacy HTTP paths, AI RPC contracts, durable recovery/retention, approved Dating/admin design and provider/native acceptance remain open.
4. Next bounded candidate: strict local post-like storage. An actual-source isolated probe initialized its fake storage to `{broken`, then called `saveLocalPostLike`. It overwrote the malformed data with a one-row list instead of rejecting it. No filesystem storage, browser account or network was changed. Whole-list concurrent writes also need inspection. This is not fixed in package 24.
5. P01/R01/R08 and the complete release plan remain partial. No claim of complete or production-ready application.
6. Inspected error dialogs still use the generic green check icon despite correct error text. Both alert hosts choose the icon from confirmation mode, not semantic severity. Explicit severity and dialog-call-site review are recorded under P04/U05, not silently marked finished. Existing 44px web reaction controls are retained, not final acceptance of the plan's 48dp Android target.
7. AI reaction vocabulary is a separate confirmed source-contract mismatch: `syntheticInteractions.ts` and migration `202608290005_real_interactions_on_disclosed_ai_content.sql` permit `like/love/laugh/wow/sad/angry`, while PostCard offers `love/fire/haha/wow/sad/applause/thoughtful`. Four choices have no exact AI server value. Do not infer deployed support from local-fixture success, silently remap meanings, or call all AI emoji functional. Coordinate one canonical vocabulary, backward compatibility and staging tests in a separately approved backend/client contract package. This package preserves all choices and truthful failure state without altering that server contract.

## Evidence

Final exports (Sentry automatic upload disabled; organization/project configuration is still unresolved):

| Artifact | Bytes | SHA-256 |
| --- | ---: | --- |
| Fixture `entry-b6d6f92420ec0a3defcb073fa77e33f9.js` | 8170633 | `F401E9A0A55AEDF58C881AF3F073F4C60FCFE0A5F5D4C99E9A6C8A408EAF73A3` |
| Normal `entry-ed30a98b8f533ee06d07dab73fe7d1aa.js` | 8171966 | `71D20107495202F8E8E5AFEEEDFBF71B2051ABF89AADA94300861DFDFE6CBDE4` |

The normal export has demo/E2E access disabled and authentication required. It is not a publication or native build. All 71 signed-out routes pass. The final master report is `tmp/master-scan/2026-09-14T01-13-14-216Z-1cbc3cdd/results.json`, `completed: true`, completed `2026-09-14T01:19:02.495Z`, counts `PASS: 96`, selected 96, not run 34. Its normal-artifact check passes with no findings and `knownSecretValuesChecked: 0`; this is not a complete known-secret, Git-history or native-binary audit.

Final checks: recorded source hashes still match, HEAD is unchanged, and scoped whitespace checks pass. No changes under `supabase` or `apps/web/app/api`. Existing Metro `http://127.0.0.1:8098/welcome` responds HTTP 200 (PID 18836); temporary test ports 8094/8095 are closed. No required verification command remains running. Existing unrelated work is preserved.

Source SHA-256 identities:

- `lib/api/postReactions.ts`: `088A41DD63F4D26FABE8C048F62062E333737034D4841111CD7D02862B9252AE`.
- `components/PostCard.tsx`: `6732D37751384F6163073E092F7848B2B77E03E4628DD444533A2F56EE172C84`.
- `lib/api/social.ts`: `947B137D062757D62A52F1C1D0C28205221A751FC4348E7811A41FF2C465C1DF`.
- `scripts/post-reaction-safety-check.cjs`: `F0BE68D1CE27875CB4EC762B2A49F3886E4B96278259F54A1D2DDEB962E2CE53`.

Inspected screenshots under `rork-2026-main/expo/.tmp/post-reaction-safety/`:

- Before, `en-360x640/reaction-picker-clipped-before.png`: `36485A0D4ECFC65A3B2135FBEC10CE75D1863D23359E0F55B8238E5E15AD2070`.
- After, `en-360x640/reaction-picker.png`: `333FCE665DE93D9E1238A79778ED1878DFB7284EBB45407CC8C2071FE49A9931`.
- Wrapping, `en-320x640/reaction-picker.png`: `38DDE38988D1930A12075425C471CC6FF82205844020CC8D2700EAE2B4E13E09`.
- Sorani feedback, `ckb-390x844/failure-reaction.png`: `659FE0E393E057237455F84F116F17418CA681B16275F0604D001BBC8CCB9FA9`.

Reproduce the isolated cases with `node scripts/post-reaction-safety-check.cjs`. The browser harness is `rork-2026-main/expo/scripts/web-interaction-smoke.cjs`; select the two `post reaction...` scenarios and `post comments expand inline and collapse` through `RORK_INTERACTION_SMOKE_NAMES`, with local access and the language/viewport variables recorded above. Native touch/keyboard, screen-reader and shaping acceptance remain separate.

# Regular Post Comment Mutations: Package 23

Date: 2026-09-14. Status: locally implemented and verified within the scope below; not release approval.

## Scope

This package covers Supabase-backed regular (non-AI) comment creation, soft deletion and explicit like/unlike. It does not change SQL, RLS, RPCs, providers, admin accounts or authentication settings. No real content is written. No commit, push, deployment or native build is ordered.

The existing dirty worktree is retained. HEAD at start: `69f658380854e2dad909d1345e044c22c5ed9fb8`.

## Reproduced Findings And Changes

- The old regular-comment APIs ignored the caller's expected owner and used the global session. All three now use the existing fixed-token `withPublicationAccount` transport. Departure, including sign-out and return to the same owner, rejects the operation result; later reads cannot follow the replacement account.
- Creation previously recovered only duplicate-key responses and trusted a mostly unvalidated row. Creation now validates post/action UUIDs, 1-1000 Unicode code points, exact action/post/author/body, approved/undeleted state and a valid creation timestamp. A lost acknowledgement is reconciled with one exact, owner-scoped read. There is no automatic write replay or post-insert author lookup. A reused ID cannot adopt different text, a different author/post or a deleted/moderated row.
- Deletion previously accepted any returned ID and treated an already-deleted retry as failure. It now requires the exact owned comment/post and a valid deletion timestamp. Uncertain results and explicit retries read the same owner's soft-deleted row. Absence, hidden rows and malformed responses are not proof of deletion. Other authors' rows are never selected for mutation.
- Like/unlike previously assumed success after a write and converted a missing count to zero. It now verifies the visible, approved, undeleted comment belongs to the requested post, sets the explicit desired state with the composite conflict key, confirms the exact own reaction (or exact null for unlike), then validates an exact nonnegative safe-integer count. Lost write acknowledgements can be reconciled without replay. A failed read/count remains a failure, with safe explicit retry of the same desired state.
- The existing comment UI keeps its per-action locks and draft. New actual-handler tests check action-ID reuse after a failed regular-comment send and a new ID for a changed draft. IDs are still in memory only.

Implementation: `rork-2026-main/expo/lib/api/postCommentMutations.ts`, delegated from `social.ts`. No visual layout or feature removal in this package.

## Verification

- Final source: **170/170 isolated mutation cases PASS**, including four final lost-acknowledgement/account-departure cases after the 166-case checkpoint.
- An initial UI test incorrectly mutated the test harness globals without remounting the captured closure. The harness was corrected to model a new render with the same pending-action ref; no application code was changed to accommodate that test.
- TypeScript, Expo lint, implementation integrity and the 76-function live-surface contract check pass.
- Translation check: 3085 active user-visible app/backend sources, 409 dynamic coverage patterns, zero missing; 12 font contracts pass. This is catalog/contract coverage, not human Sorani or native shaping acceptance.
- **6/6 focused browser scenarios PASS**: two each in English 390x844, Sorani 390x844 and English 360x640. Each run selected exactly two of 104 scenarios (102 unselected), using local fixtures. The scenarios require their fixtures and exercise inline read recovery plus failed create/like/delete storage while preserving draft/confirmed state. Screenshots of English send failure, Sorani read retry and compact deletion failure were inspected: content and feedback are visible, no overlap in the inspected area. No native keyboard or physical touch acceptance is claimed.
- Fresh normal Expo web export PASS with demo/E2E test access disabled and authentication required. All **71/71 explicitly selected signed-out routes PASS** on that artifact. This checks rendered public/auth boundaries, not authenticated feature completeness.
- Full default local master: **95/95 PASS**, with **34 other stages unrun by the runner**. Includes the final 170 mutation cases, 143 AI-reader, 118 regular-reader, 116 AI-mutation and 14 community-comment cases. All selected stages completed in one final scan; no selected stage was skipped or left running. Native/store configuration checks are not device/provider acceptance.

Tests execute actual client/account/UI source with isolated transport and an in-memory query model. They are not executed PostgreSQL/RLS, real multi-client transactions, provider calls, native storage or physical-device acceptance. Browser checks use local fixtures, not authenticated Supabase mutations.

## Remaining Boundaries

1. Local migration `202606270002_master_data_gaps.sql` permits own reaction rows through `post_comment_reactions_manage_own`. The returned count is visible under RLS, not a global total. An explicit server aggregate contract and staging verification remain necessary. No policy was loosened.
2. Owner soft-delete recovery relies on the existing `comments_manage_own` SELECT visibility. If the deployed policy does not expose that row, confirmation fails safely. SQL and concurrent target visibility remain authoritative; the client read/write/read sequence is not atomic.
3. A request already dispatched before account departure may commit for its original owner. This patch prevents follow-up requests and stale UI success; it cannot cancel or roll back an already accepted server write.
4. Regular-comment retry identity survives only within the mounted draft. Closing/reloading after an unknown result can lose it. Durable recovery/retention, process death and independent runtimes remain P01/R01/R08 work.
5. AI comment creation still has no server client-action-ID argument. Global reactions, legacy HTTP paths, local whole-list comment storage, other action lifecycles and approved Dating/admin design are not closed here.
6. Next bounded client candidate: regular post likes. An actual-source isolated probe called `likeLivePost(POST, OTHER)` while the current account was OWNER; it returned true and stored OWNER as the reaction user (one modeled write, zero network writes). The first probe lacked a `post_reactions` fixture table and was inconclusive; rerunning with that explicit fixture reproduced the behavior. This is not a live RLS exploit. Do not conflate it with the comment fix.
7. Staging/native/device tests, Sentry/provider configuration and the rest of the main plan remain open. R01/R08/P01 are not globally complete.

## Final Evidence

Master evidence: `tmp/master-scan/2026-09-14T00-31-58-978Z-0c6c3a4f/results.json`, `completed: true`, completed `2026-09-14T00:37:17.823Z`, counts `PASS: 95`, 95 selected, 34 not run. The original HEAD remains unchanged and the source hashes below still match after verification. Scoped whitespace checks pass. No changes under `supabase` or `apps/web/app/api`; existing unrelated work is preserved. The existing Metro at `http://127.0.0.1:8098/welcome` responds HTTP 200 (PID 18836). Temporary test ports 8094/8095 are closed. No required verification process remains running.

| Artifact | Bytes | SHA-256 |
| --- | ---: | --- |
| Fixture `entry-53f48965c93f51ee2016c0bb273e1d88.js` | 8169046 | `1B943128EBA83BE7F078D66B1AA6AB1993A41F76BD37738150507686CDED4194` |
| Normal `entry-9e57872fce10994a75f1a4d7c95e39c3.js` | 8170379 | `E46805437FF1FDC0957903156B1888082C59E0A6AD040B4C020E2E43DB234510` |

The scoped normal-artifact check passes with no findings. `knownSecretValuesChecked` is **0**; this is not a full known-secret comparison, Git-history/native-binary audit or proof of no secrets. Sentry organization/project configuration remains unresolved; automatic uploads were disabled for both local exports.

Inspected screenshots (under `rork-2026-main/expo/.tmp/`, regenerated by subsequent runs):

- `synthetic-comment-safety/en-390x844/comment-draft-preserved.png`: `185F439599392720CD3D50AC46BD2ED1FB9036231B581764F4264FBC33399670`.
- `synthetic-comment-reads/ckb-390x844/read-failure.png`: `B20BEF09DE9B2C08D9AFBECA1B15834EE373A1EF632A6E452F9CADAABB20EF9D`.
- `synthetic-comment-safety/en-360x640/comment-delete-preserved.png`: `D538FB9F5A9E67EFD72D6A5C87C98A7EF77E956A46C99A7D20E5521BC5ABEF66`.

Implementation/test source identities:

- `postCommentMutations.ts`: `DD18D49426983FFF48E23CEBCB56304B877E21A1C056093BD5CE4AD273C5EB83`.
- `social.ts`: `76EA12081E7367DA81D4F1590695BC8E7F15A4C21E066020DD58570BA3493C95`.
- `scripts/post-comment-mutation-check.cjs`: `A1777349FD8D183A90003BCE322DC42A71F3524267EAC50609B593D2849B0F58`.

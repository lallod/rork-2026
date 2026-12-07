# Post/media publication recovery and visibility safety

Date: 2026-09-13. Eighth bounded local package, starting P01 of the consolidated physical-test plan.

## Reproduced problems

1. In an isolated lost-response probe, retrying the same post produced two parent rows instead of one. Parent and media publication were separate and the post form did not supply a stable request ID.
2. The Supabase post path ignored the selected visibility. Selecting Private or Followers could produce an approved public post; the stored row had no visibility field. This is a privacy defect, not just missing polish.

The probes used actual client functions with a limited in-memory query fixture, not real accounts or database writes.

## Implemented

- Post creation now reuses a client request ID for an unchanged draft during the mounted form's lifetime. Reverting to an earlier draft reuses its ID; stable asset IDs prevent renewed signed URLs from creating new identities.
- The parent write uses the existing pinned-account confirmation helper. An uncertain response is reconciled by exact ID and owner. Body, hashtags, approval and deletion state must match before media is attached.
- Each media position gets a deterministic UUIDv5 derived from the parent ID. The existing installed `uuid` package is now an explicit Expo dependency; the lock change adds that dependency without upgrading packages.
- Media recovery reads the existing set first, validates IDs, parent, asset/URL, type, order and deletion state, and inserts only missing rows. A failed or missing batch acknowledgement gets one read-back. Unknown, duplicate or conflicting rows cannot be accepted, replaced or resurrected. No automatic destructive cleanup was added.
- Account changes reject stale continuations and results, while writes keep the initiating account's token.
- Private/Followers and unknown visibility are rejected in the Supabase client API. The creation form also stops before media upload, keeps the draft and selection, and shows an English/Sorani warning. It never silently changes the selection to Public.
- The legacy HTTP request still omits client-only account/request metadata. This does not provide idempotency or new visibility behavior for the legacy server.

No backend/schema/policy/RPC, provider configuration or admin account was changed. No real content was created, and there was no deployment, commit or push.

## Verification

- **47/47 new isolated cases PASS**, covering normal 0/1/6-image posts, stable identity, lost responses, partial media, retry, same-ID concurrent calls, ownership/state/content collisions, account changes, legacy payload isolation and unsupported visibility before upload/write.
- **94/94 publication-account**, **62/62 publication-confirmation** and **66/66 creation-draft** regressions PASS. TypeScript and Expo lint PASS.
- **80/80 default local master stages PASS**, with **34 other registered stages unrun by the runner**. Evidence: `tmp/master-scan/2026-09-13T15-19-12-334Z-028e695e/results.json`.
- The first scan had two test-harness import errors in comment/story checks after adding the module. The maintained shared fixture now loads the actual helper and UUID implementation; neither suite's assertions were removed. The complete rerun above passes.
- Fresh fixture export: **5/5 English and 5/5 Sorani creation-draft browser scenarios PASS**, Chromium at 390 x 844. Each run selected these five scenarios and skipped the other 81; this is not a rerun of all 86. English story and Sorani post discard screenshots were inspected: dialog text/actions fit, cancellation retains content, and story media removal/replacement remains covered. Evidence images: `rork-2026-main/expo/.tmp/creation-draft-safety/en-390x844/` and `rork-2026-main/expo/.tmp/creation-draft-safety/ckb-390x844/`. The new live-visibility rejection itself is covered by isolated form/API tests, not an authenticated browser or native session.
- A subsequent **normal web export PASS** has demo/E2E access disabled and required authentication enabled. **71/71 explicitly selected signed-out routes PASS** on this artifact at 390 x 844, with no captured page errors or horizontal document overflow. Protected-route entry checks do not demonstrate signed-in feature behavior.
- Fresh normal-artifact secret/project-origin check PASS: `tmp/master-scan/2026-09-13T15-28-06-343Z-770ff4e3/results.json`. This ran after export completed. The earlier full scan's artifact checks apply to the previous export.
- Focused tracked-file `git diff --check` PASS. The new suite is registered in both the default master scan and the settings/account CI command; no remote CI run was triggered.

These isolated tests do not model PostgreSQL, RLS, live trigger execution, true multi-device races or native behavior.

## Source and artifact identity

Base HEAD: `69f658380854e2dad909d1345e044c22c5ed9fb8`, with existing uncommitted work retained. This report describes the local tree, not that commit alone. No backend working-tree changes are present.

Final normal entry bundle: `entry-7e76f11970b31cdc82b84dd3b8c77a6e.js`, 8,131,073 bytes. SHA256: `D388A20ACC974AE6FA168F84CC1759F77F8C9F8BF1D922325410C2FAD272C7BE`.

The normal export replaces the temporary fixture export. No development bypass was enabled in its build flags. The existing Sentry missing organization/project warning remains unresolved; automatic Sentry upload was disabled only for these local exports. No signed native build, deployment or physical-device run was performed.

## Remaining work and next boundary

1. **P01 remains partial:** the parent and media are still separate writes. A public parent may be visible before its media completes. An atomic RPC/transaction or a supported non-public intermediate state needs a separate reviewed server contract and staging acceptance.
2. The service creation RPC still has no request-ID parameter. Client-only IDs cannot fix uncertain committed service submissions. Review the existing RPC rather than adding an incompatible parameter.
3. Form request maps/upload caches are still memory-only. Reload, process death, another device, and deliberately changed submissions are not covered by this retry identity. Durable account-bound recovery, direct-story lifecycle and reference-aware retention remain open.
4. **P02/R09 visibility gap:** blocking unsafe private submissions is a temporary safety boundary, not a completed private/followers feature. Define and enforce audience visibility in reads, writes, media and interactions, with ordinary-owner/follower/non-follower/guest staging tests. Also verify the persistence/display contract for mood and location, which this post path does not store.
5. Verify current staging UUID, ownership, media and moderation policies against the exact final client build. Moderation changes or conflicting edits must not be overwritten merely to make a retry succeed.
6. Sorani human review, native/physical acceptance, the approved Dating design, admin work and the remaining phases retain their status in the consolidated plan.

Next: review the atomic post/media and idempotent service contracts, then implement the agreed durable recovery boundary. Keep backend changes separate from frontend polish and do not publish automatically.

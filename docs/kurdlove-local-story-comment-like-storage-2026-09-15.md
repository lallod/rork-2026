# KurdLove: local story/comment-like storage, package 26

Date: 2026-09-15. Status: package 26 implemented and locally verified; not whole-app, staging or native acceptance.

## Scope And Fixes

- Strict local story and comment reaction stores replace silent empty-list recovery and invalid-row filtering. Malformed JSON, invalid fields, ambiguous duplicate identities and read failures reject without overwriting the original bytes.
- Each shared storage key has one in-runtime write queue across all owners and targets. Updates preserve unknown metadata, other rows and existing row order. Desired-state writes do not duplicate a reaction. Queued reads wait for already accepted writes.
- Inputs are checked before I/O. URL-containing profile-photo story IDs remain supported. Failed or ambiguous writes are not rolled back or automatically replayed; subsequent explicit reads can establish the stored state.
- Story and comment reaction reads have account/cancellation guards, explicit retry controls and disabled mutation while reads are unresolved. The comment list and reply draft remain usable when only likes fail; unknown comment counts show `...`, not a fabricated zero.
- Story playback pauses during reaction loading, errors and writes. Explicit next/previous/close navigation remains available. Both new retry controls are 48x48; the new story error is translated into Sorani.
- Local comments use local reaction persistence even under live app mode. Profile-photo stories use local reaction query keys, matching their actual storage source.
- Local write confirmations are checked before UI success. Separate cache maintenance failures do not report a confirmed storage write as failed. Existing account/departure and immediate-pending guards remain in place.

## Verification

- 148/148 new actual-source isolated storage/query/UI cases pass. Covers malformed foreign-owner rows, duplicates, metadata, concurrent writers, reads during writes, before/after-write failures, retry, stale account/canceled reads, double dispatch, invalid confirmations and source routing.
- Earlier actual-source suites: 105/105 synthetic activity checks and 116/116 synthetic comment checks pass.
- TypeScript, Expo lint, implementation integrity and package-script integrity pass (293 commands in 10 packages).
- Sorani coverage: 3,090 active user-visible sources, 412 dynamically covered source patterns, 0 missing. Twelve font-contract cases pass. This is not human translation/native shaping acceptance.
- Final-source browser matrix: **24/24 PASS**, four selected scenarios in each of en/ckb 390x844, en/ckb 320x640, en 360x640 and en 1280x900. Each invocation leaves 104/108 scenarios unselected; this is not the full interaction suite or native testing.
- Browser checks require local fixtures. They cover write failure/retry, reload persistence, corrupt JSON and invalid foreign-owner rows, untouched bytes, usable comments, retained comment/story drafts, disabled likes until recovery and 48x48 retry targets. An error keeps the story open beyond its normal 5-second lifetime (checked after 9 seconds). No page exceptions occurred in the new recovery scenarios.
- Normal export passed with auth required and demo/E2E access disabled. **71/71 explicitly selected signed-out routes PASS** on that export.
- **98/98 default local master stages PASS**, with 34 other stages unrun. Evidence: `tmp/master-scan/2026-09-15T12-13-05-099Z-dbfca226/results.json`, `completed: true`, completed `2026-09-15T12:18:29.702Z`. Includes the new storage stage, previous account/comment/reaction suites, final TypeScript/lint and final-artifact checks. No authenticated staging/native/physical approval is inferred.
- `agent-browser` was not installed; verification uses the existing repository Playwright harness without adding a dependency.
- The normal artifact scan has no findings, with `knownSecretValuesChecked: 0`; it is not proof about every possible credential, native binary, runtime injection or Git history. Sentry organization/project remain unconfigured. Automatic upload was disabled, not newly provisioned.
- The first browser attempt failed because the test expected an ARIA selected attribute that this web wrapper does not emit. The assertion now checks the actual label, displayed count and storage. No application guard was weakened.
- A subsequent visual review found the new Sorani story error too close to the right edge at 320px. Symmetric padding was added, layout bounds asserted, a new fixture export built and all 24 selected scenarios rerun. Only this final-source matrix is counted above. The separate crowded Feed navigation remains a P04/U03 item.

## Build And Screenshot Evidence

- Final fixture entry: `entry-94a2ce03b5a4e95d6875b476bc0f6d48.js`, 8,177,976 bytes, SHA256 `1D18C2C1188093B622DC6EAF2FDCCC9599D96DA26B1A84F82FA0FFE6B892A72D`.
- Final normal entry: `entry-e72733ca85bb8a156123769638761bbc.js`, 8,179,309 bytes, SHA256 `A5A9F11F4580E755D62744E5F3F7931B8B53F32668CF174F9CCC66944D855774`.
- Screenshots: `expo/.tmp/local-story-comment-like-storage/<language>-<width>x<height>/comment-like-read-error.png` and `story-like-read-error.png`. English/Sorani mobile captures were visually inspected; these files are ignored local evidence, not automatically included in Git.
- Final Sorani 320px story screenshot SHA256: `9AADA8DDFFC1A2B4BF7C435A48D4BCD24EF506354F1CB23D9059795FD88F97D1`; comment screenshot: `5263BBC155AC1595832DD1E8513B350AD7A2ED90ABB246D5CCFAFC8372ABD983`.
- Source hashes (SHA256): `localStoryLikes.ts` = `8088E81B388568ACD8A32D5A367193D635A75BD60A806543B1DAB2F1AD9FF2C4`; `localCommentLikes.ts` = `A04A90F64EB35A3757E58E9DF279CEC6BCB4E685E978EC21C225D0B74F83E9B8`; `story-viewer.tsx` = `7185E04DD1827D399F4A21E45A3D620525E9A903BB481613638AC5432CF4C5BB`; `CommentsSheet.tsx` = `9F846848152FAB25A40717DAB1DFBD4DDC85BD94AEE0A9498A6DE69195F77084`.
- Test hashes: root `scripts/local-story-comment-like-storage-check.cjs` = `9FEEFD161F8201611614C06C48A6ABFCC7680BF15C02663A618B70AEDEC698EB`; Expo `scripts/web-interaction-smoke.cjs` = `561D28338F81F4FAEC3D9B8D58117A2F751F8760B5801D79C098522AD6188D25`.
- Final source/artifact hashes match the recorded inputs. Scoped diff checks pass. Backend paths are unchanged; HEAD remains `69f658380854e2dad909d1345e044c22c5ed9fb8`. Existing Metro PID 18836 responds HTTP 200 at `http://127.0.0.1:8098/welcome`; temporary 8094/8095 servers are closed. No commit/push, deployment or native build order occurred.

## Remaining Boundaries

- These queues serialize only within one JavaScript runtime, not across tabs, devices or processes. Accepted writes retain their initiating owner; leaving a screen suppresses callbacks but does not revoke accepted storage intent.
- Corrupt bytes are preserved, not automatically repaired. User-facing recovery/export and cross-runtime transaction design remain separate work.
- No backend, SQL/RLS/RPC, auth/provider/admin settings, real user data, commit, push, publication or native build order is included.
- Next confirmed issue: the separate `localComments.ts` store still turns malformed data into an empty list, filters/deduplicates rows during persistence, and can overwrite the original bytes. An actual-source isolated probe returned `readLength: 0`, `writes: 1`, `corruptOriginalPreserved: false` for `{broken`. No network or real storage was involved. Fix its read/add/delete semantics and consumer recovery in the next bounded package.
- AI reaction vocabulary, server-side aggregate counts, other local lifecycles, profile-header overlap at 320px, generic alert severity, approved Dating/admin design, staging and native/physical acceptance remain open in the master plans.

This package is not a claim that the entire app is finished or ready for publication.

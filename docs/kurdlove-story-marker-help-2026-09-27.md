# Story retirement marker: safe help boundary

Evidence for A02 in `PLAN.md`, not another plan. Date: 2026-09-27.
Git base: `69f658380854e2dad909d1345e044c22c5ed9fb8`. Tests used the changed
working tree, not a clean commit or signed candidate.

## Specific remainder resolved

The malformed-marker limitation in the [21 September report](kurdlove-story-verification-recovery-safety-2026-09-21.md)
still existed: storage stopped safely, but the generic error only offered retry.
Cached entries could also leave an old remove action visible during a failed read.
Three initial actual-source checks failed before the change.

- Malformed retirement markers now produce a distinct error code without raw
  contents, account IDs or project URLs in the error.
- The marker and pending records remain untouched. Reading stops before journal
  contents; creation/replay stay blocked. No marker reset was added.
- English/Sorani explanations link to the existing support section. Navigation
  contains no private recovery data, and departed/busy handlers cannot open it.
- Failed reads hide cached resume/remove candidates. Retry only reads; successful
  revalidation restores normal choices. Feed and Profile share the hook/notice.
- Valid deletion markers and transient storage failures keep their existing
  behavior. The new suite joins the existing story-account-deletion check.

## Executed checks

| Check | Result |
| --- | --- |
| `node scripts/story-marker-help-check.cjs` | 19/19: malformed/unknown markers, restart, foreign account/project, I/O failures, stale cache, busy/departed handlers and refreshed status. |
| `pnpm active-app:story-account-deletion-check` | 31/31 existing deletion cases and 19/19 new help cases. |
| `node scripts/story-publication-journal-check.cjs` | 59/59. |
| `node scripts/direct-story-recovery-check.cjs` | 42/42. |
| `node scripts/story-upload-recovery-check.cjs` | 38/38. |
| `node scripts/story-recovery-visual-check.cjs` | 36/36: 320/360/390 widths, EN/Sorani, light/dark, pending/error/help. |
| `pnpm rork:check` | Typecheck passes; no lint errors, same two prior cleanup warnings under B06. |
| `pnpm i18n:check` | Pass: 3311 active visible sources, zero missing. Not human linguistic acceptance. |

The visual fixture uses the actual notice, translations, font and RN Web controls,
mocked providers and blocked network. It checks 48px controls, keyboard access,
disabled actions, no overlap/clipping, no English leakage in Sorani, and no page
errors/requests. Screenshots wait for the existing press animation to settle.
[Result matrix](verification/story-marker-help-ui-2026-09-27.json).
These two screenshots were visually inspected:

![Sorani, 320px, dark](verification/story-marker-help-ckb-320-2026-09-27.png)
![English, 390px, light](verification/story-marker-help-en-390-2026-09-27.png)

The first browser attempt was stopped by sandbox process creation (`EPERM`);
the same isolated test passed with permitted process access. Fixture Error
constructors were aligned across VM modules, without relaxing production checks.

## A02 closure using retained evidence

Earlier protections are retained, not rescanned. The locked criterion permits a
tested recovery path **or** a documented safe barrier, not universal data repair.

| Registered storage family | Retained evidence and outcome |
| --- | --- |
| Chat/story drafts, copies, route recovery, receipts | [Prior deliveries](verification/consolidation-2026-09-27.md), [project isolation](kurdlove-chat-draft-project-isolation-2026-09-27.md): owned recovery tools; projectless content preserved/blocked. |
| Live outbox, local history/requests/send journals | [Outbox isolation](kurdlove-message-outbox-project-2026-09-22.md), [local project isolation](kurdlove-local-message-project-isolation-2026-09-27.md), [browser coordination](kurdlove-local-message-coordination-2026-09-27.md): validated new data; unproven legacy content unopened. |
| Registration/profile drafts | [Registration cleanup](kurdlove-registration-draft-cleanup-2026-09-27.md), [profile repair](kurdlove-onboarding-draft-repair-2026-09-27.md), [legacy inventory](kurdlove-legacy-setup-draft-inventory-2026-09-27.md): explicit owned paths; old projectless records preserved. |
| Local moderation requests | [Storage protection](kurdlove-local-moderation-storage-2026-09-27.md), [owned cleanup](kurdlove-demo-request-cleanup-2026-09-27.md): unknown old data is not silently parsed, assigned or erased. |
| Verification/direct-story recovery | [Safe recovery](kurdlove-story-verification-recovery-safety-2026-09-21.md), [verification help](kurdlove-verification-help-2026-09-21.md), this report: stop/support for unknown status, no blind publication. |
| Generic media journal | [41-case media-boundary delivery](kurdlove-media-recovery-scope-2026-09-27.md): account/project envelopes; intact legacy quarantine. |

A02's registered local recovery-or-barrier scope is complete on this evidence.
Preservation is not content recovery. Delivery/partial acceptance stay A03/A06;
shared media lifetimes A04; retention/real deletion A05; encryption/backup B05.
Physical OS/process behavior remains in T tests and is not silently approved.

## Tested source identity

SHA-256; first four paths are under `rork-2026-main/expo`:

| File | SHA-256 |
| --- | --- |
| `lib/stories/storyPublicationJournal.ts` | `a796fa2517c46dec83ae325670e5d1e5ab78c71bc11cd741e4d55a601e934033` |
| `lib/stories/useDirectStory.ts` | `02e2115256f2002c0deea89971e953c1b4f23db60675cc05543b97db954ed189` |
| `components/StoryRecoveryNotice.tsx` | `475263de2095c955fb1839deed94dcbac9ad00f2c0c0ada46470653a9b3c232a` |
| `lib/i18n/soraniManual.ts` | `f4b05506b484f86091befa7c9147c75421b002fc80fd6152392bcccd1d1d1d1d` |
| `scripts/story-marker-help-check.cjs` | `48771cb1aaf57ce5d25ef792f9bef1356fdc2d26086fdb7d7ee88ea28c109926` |
| `scripts/story-recovery-visual-check.cjs` | `9bc9f6215cc79858ffccb6d9164eccc78819f4650901a6951d41d980613c1781` |

No backend change, real user-data access, live support submission, new native
build, physical test, commit/push or publication occurred. No fresh whole-app audit.

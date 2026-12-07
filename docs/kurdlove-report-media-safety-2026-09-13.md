# Private report evidence safety

Date: 2026-09-13. Fifteenth bounded local package, continuing P01/R08.

Follow-up: [sixteenth package, support drafts and submission](kurdlove-support-draft-safety-2026-09-13.md) implements the next form task named below. The counts and handoff in this report remain historical evidence for package fifteen.

## Reproduction and changes

The initial isolated run had 13 failures among 16 assertions against the previous client sources. These reproduced premature private-object deletion, losing unacknowledged cleanup identities, and continuing uploads/metadata writes after account changes. They are fixture findings, not confirmed production incidents.

- Report uploads use one account-scoped client for the entire batch, including file upload, metadata reconciliation and explicit cleanup. Account checks run after image decoding and storage/metadata responses. A to signed-out to A also invalidates the old operation.
- The shared uploader accepts optional current-account and rollback guards. Private report evidence opts out of destructive compensation after uncertain metadata writes. Other uploaders retain their existing default compensation behavior.
- Explicit partial-batch cleanup no longer deletes storage before the reference-aware server RPC. Only IDs actually returned as queued are removed from the local journal; empty, malformed, unrelated, partial and failed acknowledgements preserve unacknowledged entries. Foreign-owner paths are rejected.
- Automatic recovery never deletes or queues private evidence merely because a report/media row is absent or unreadable. A confirmed owner-linked report retires its local journal entry without deleting the object. Uncertain evidence stays tracked.
- The shared recovery pass pins its original account and rechecks account/active-upload state after async reads. Normal non-report orphan cleanup remains available. Queue operations remain serialized, with no reentrant journal writes inside the recovery pass.
- Supabase report insertion uses the existing account-scoped transport after verifying the current user and optional expected caller. A response arriving after account change cannot return successful completion to the old caller. The caller still controls its mounted unknown-result lock.

## Verification

- **38/38 new isolated cases PASS**, `scripts/report-media-safety-check.cjs`. The fixture loads actual account capture/publication, report API, upload, transaction, journal and recovery modules. Storage, database, image decoding and AsyncStorage are mocked; no network or real report writes.
- **15/15 report/API/media regressions PASS**, `scripts/discussion-safety-behavior-check.cjs --area=reports`. Its duplicate media fixture now reuses the new actual-account fixture. Previous expectations of immediate private-file deletion were replaced by explicit preservation/server-handoff assertions, not removed.
- **49/49 report-form callback/draft regressions PASS**. TypeScript/lint, implementation integrity, media integrity, client session-race and live-surface source checks passed.
- The new suite is registered in the default local master runner and settings/account CI chain. Normal web export PASS with demo/E2E access disabled and authentication required; **71/71 explicitly selected signed-out routes PASS** at 390x844, with no captured page errors or horizontal document overflow. These are access-entry/route checks, not authenticated acceptance. The repository Playwright suite was used because the `agent-browser` CLI is unavailable.
- No visible UI changes in this package. The preceding package's screenshots and 18 focused browser scenarios are historical evidence, not reruns of this package or proof of actual native behavior.

## Open boundaries

1. Private uploads still use new time/random paths per new attempt. There is no durable report request ID or complete upload/report reconciliation across remounts/devices. Retrying a pre-report failure can leave multiple retained private objects. This package prevents destructive uncertainty handling; it does not establish exactly-once delivery.
2. Unknown private entries remain in the existing unencrypted, account-labelled journal, which stores IDs/paths/timestamps, not images, report text or tokens. It is not project-scoped and its shared 100-entry limit can eventually block more uploads. Retention, expiration, secure storage, project scoping and verified orphan resolution remain required work. No silent journal dropping or time-based deletion was introduced.
3. Server cleanup is a handoff, not a claim of completed physical deletion. Existing migrations define a deletion queue, reference checks and claim/complete guards. The worker enablement, deployed schema, private read policies, object deletion and concurrent report/cleanup serialization were not tested or changed. Missing acknowledgement conservatively keeps local tracking, including already-queued jobs whose response was lost.
4. The generic non-report orphan-delete contract still requires staging/concurrency verification; late active flags and account changes are covered only in isolated client tests. Multiple independent runtimes and in-flight server requests cannot be cancelled by a client guard.
5. The legacy HTTP reporting path and synthetic hide/block RPC transport are not redesigned here. The report form's late-response UI guards do not replace transport-level verification for those calls.
6. Support topic/details in `settings-detail.tsx` still need navigation-loss and same-render duplicate-submit reproduction, then draft protection. This is the next bounded P01/R08 form task. Other open plan phases, approved Dating polish and admin work are unchanged.
7. Native picker, keyboard/back gestures, OS process death, secure persistence and physical iPhone/Android acceptance remain untested. No staging, database/RLS/RPC/backend/admin/provider edits, real-content writes, deployment, native build order, commit or push.

## Evidence identity

Base HEAD: `69f658380854e2dad909d1345e044c22c5ed9fb8`. Results apply to the local dirty working tree, not remote CI or the base commit alone. Existing unrelated changes are preserved.

Normal export: `entry-7ea1226d28e46a74035a65cd8dba335e.js`, 8,151,417 bytes, SHA256 `F5D8413FE63B1DD5D980E4581071A0113D60CD80028A518B5B5EA58EB1FC35A9`. The existing Sentry organization/project warning remains; local upload suppression is not provider configuration. No native build was ordered.

The temporary route-test server closed. Existing Metro 8098 (PID 18836) remains running and `/welcome` returns HTTP 200. It serves a development bundle, not this static export. Supabase and web API trees remain unchanged. Focused diff whitespace checks passed.

Final default local master scan: **87/87 stages PASS**, with **34 other stages unrun by the runner**. Evidence: `tmp/master-scan/2026-09-13T19-04-09-073Z-9f1d19cf/results.json`, completed with no failures. This includes final artifact checks, TypeScript/lint, i18n and existing account/publication/media regressions. It is not all registered tests or a launch approval.

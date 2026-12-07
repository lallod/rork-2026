# A04 evidence: report and verification form images

Date: 2026-09-28. Delivery evidence for the existing A04 task in `PLAN.md`, not a new plan.

## Scope and reproduction

The working tree is based on `69f658380854e2dad909d1345e044c22c5ed9fb8` and includes substantial previous changes. It is not a frozen release candidate. [Source checksums](verification/form-image-source-2026-09-28.json) identify the relevant files.

Two [pre-change callback probes](verification/form-image-ownership-baseline-2026-09-28.json) reproduced private prepared images remaining after a picker returned to a departed account: one report-evidence flow and one verification-selfie flow. Both pass after the scoped changes.

This delivery only connects report evidence and verification selfies to the previously delivered picker lease. No backend, database, auth, remote retention, layout redesign, publication, commit or push was performed.

## Delivered

- An in-memory draft owner retains newly picked images for their visible previews. React's committed selection determines which references can be released after replacement, removal or a selection limit.
- A render-version guard prevents an older render from deleting a newer picker result. Deferred unmount cleanup tolerates React effect replay without losing a populated draft.
- Existing/unknown URIs do not become owned by merely appearing in a form. If independent picker roots claim the same path, ownership is ambiguous and the path is deliberately preserved.
- Uploads retain a separate reader before asynchronous work. Leaving a form or switching accounts releases the preview reference, but not a reader still using the source.
- Report selection now hands over ownership; removed/over-limit images are cleaned after the updated preview commits. Successful reports clear their completed selection. Upload failures and uncertain report results keep the current selection while the form is open.
- Verification replacement, successful completion, account change, section departure and unmount release their unused private previews. Cancelling the picker retains the existing selfie. Rapid repeated picker invocation is blocked, and submission is disabled while selection is in progress, including an accessibility busy state.
- Verification captures its reader before dispatching the mutation, not only when its upload begins. A queued offline mutation can outlive the form; its reader is released by the mutation's settled callback, even for a stale account. An older successful response cannot clear a newer selected selfie.

These two flows persist server asset IDs/paths, not these private local preview URIs. Their existing server recovery and evidence-retention rules remain unchanged. No uploaded report evidence or submitted private selfie is deleted by this client cleanup.

## Verification

| Check | Result | Boundary |
| --- | --- | --- |
| `node scripts/form-image-ownership-check.cjs` | 32/32 pass | Actual owner/lease/hook logic and extracted form callbacks; controlled picker, transport and storage fixtures |
| `node scripts/form-image-browser-check.cjs` | Chromium and WebKit pass | Actual React hook/lease, real blob URLs, decoding and pixel checks in a network-isolated fixture |
| `node scripts/report-draft-safety-check.cjs` | 49/49 pass | Existing report callback/account/retry protections |
| `node scripts/report-media-safety-check.cjs` | 38/38 pass | Actual upload/account/recovery sources with mocked storage/database |
| `node scripts/verification-recovery-behavior-check.cjs` | 54/54 pass | Existing recovery cases and rendered control states, including the new picker-busy state |
| `node scripts/remaining-work-audit-probes.cjs` | 26/26 pass | Existing isolated settings/account callbacks, whose fixtures were affected by the new reader contract |
| `pnpm rork:check` | Pass, zero errors | The two existing cleanup-hook lint warnings remain under B06 |

[Ownership results](verification/form-image-ownership-2026-09-28.json) include replacement, removal, selection caps, late callbacks, effect replay, active readers, ambiguous ownership, failed/uncertain submission, queued mutation, synchronous dispatch failure and old-response/new-selfie isolation.

[Browser results](verification/form-image-browser-2026-09-28.json) show actual StrictMode effect replay, working preview pixels, retained active readers after replacement/account change/unmount, and exactly-once final release. Original images remain readable. No page errors or external requests occurred. Fixture captures: [Chromium](verification/form-image-chromium-2026-09-28.png), [WebKit](verification/form-image-webkit-2026-09-28.png).

Existing extracted-source test fixtures were updated for the new reader argument and picker-busy value. Their earlier missing-fixture-variable failures were not product defects. The full old verification visual gallery was not rerun; layout and its prior evidence were not changed. The new browser check concerns lifecycle behavior, not a fresh full-screen design approval.

The new focused check is registered in the existing quality runner and package scripts. No full master scan was repeated, and overlapping checks are not added into a readiness percentage.

## Boundaries retained in the single plan

- The helper is for in-memory form previews only. It must not be used to delete persisted post/story/event/service/profile draft images without their durable handoff.
- Independent ambiguous owners are kept, not guessed safe to delete. Best-effort cache/blob cleanup is not secure erasure or a cross-process reference inventory.
- Remaining A04 application work is the already listed post, profile/onboarding, event, service and direct-story handoffs plus last durable references to shared final files.
- Live two-account/server behavior stays in A06. Actual OS picker behavior, process death, storage pressure and native resource limits stay in T08/T19/T20. This is not physical-device acceptance.

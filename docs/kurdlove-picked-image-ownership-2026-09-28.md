# A04 evidence: successful picker handoff and chat image ownership

Date: 2026-09-28. This is delivery evidence for A04 in `PLAN.md`, not another work plan.

## Scope and source

- Local working tree based on `69f658380854e2dad909d1345e044c22c5ed9fb8`; it contains substantial earlier changes and is not a frozen release candidate.
- [Exact source checksums](verification/picked-image-source-2026-09-28.json) identify the relevant implementation and test files.
- The delivered scope is explicit ownership of newly prepared picker results, integrated into chat image attachments. No backend, database, auth, design, language catalog, deployment, commit, or push change.
- Earlier internal render-resource delivery remains valid. This work concerns the returned image, not a repeat of that completed repair.

## Reproduced gap

Successful selection previously returned image URIs without a cleanup owner in the chat attachment callback. Private prepared images remained after successful remote upload, failures, or account departure.

[Pre-change chat evidence](verification/picked-image-ownership-baseline-2026-09-28.json) contains 27 assertions: 23 reproduce missing cleanup, three expect the new explicit local-preservation contract, and one cancellation assertion passes. These are **not 26 independent product defects**. The prior implementation did not delete local history images; the three preservation assertions specify how the new cleanup must keep that property.

## Delivered behavior

1. `createPickedImageLease` owns only newly prepared results handed over by the picker. It does not claim files discovered in old drafts.
2. Explicit `retain` consumers share a reference count. Cleanup runs at the last release, once, without invalidating a reader still using the image.
3. Library and camera helpers accept an optional lease without changing existing URI return types. Closed owners cannot start selection or receive a usable result; late unused results are released.
4. All picker source images are protected, including canonical path aliases. Missing or ambiguous source identity is retained. Actual removal still uses the existing narrowly validated native cache/blob cleanup helpers.
5. Chat creates a lease for each image attempt and releases it after the awaited upload/send sequence, including failure or account departure. Independent attempts do not clear one another.
6. If chat passes the local URI to history/outbox storage, it marks the image preserved **before** the write. A lost write response cannot cause a potentially committed image to be deleted.
7. Cleanup failure is best-effort and cannot interrupt another release. No directory sweep, remote deletion, or secure-erasure guarantee is introduced.

The shared registry belongs to an explicit lease family. This is not a global or persistent reference registry. Independent root leases must not claim the same existing file; sharing uses `retain`. Current chat selection receives newly generated results and does not distribute those private URIs to independent roots.

## Verification

| Check | Result | Boundary |
| --- | --- | --- |
| `node scripts/picked-image-ownership-check.cjs` | 63/63 pass | Actual lease/native cleanup/picker and extracted chat callback with mocked filesystem, OS picker, upload and storage |
| `node scripts/chat-image-account-safety-check.cjs` | 61/61 pass | Existing account-safety regressions; no live server operation |
| `node scripts/profile-image-lifecycle-check.cjs` | 70/70 pass | Existing profile variants and picker cleanup regressions |
| `node scripts/native-media-lifecycle-check.cjs` | 75/75 pass | Existing simulated native media interruptions; not physical OS evidence |
| `node scripts/picked-image-browser-check.cjs` | Chromium and WebKit pass | Real browser blobs, actual converter/lease, image decoding and pixel checks in an isolated fixture |
| `pnpm rork:check` | Pass, no errors | Two pre-existing cleanup-hook lint warnings remain under B06 |

[Ownership results](verification/picked-image-ownership-2026-09-28.json) cover both release orders, subset sharing, duplicate/late handoff, original aliases, asynchronous readers, failed cleanup, picker closure at every asynchronous step, remote chat success/failure/departure, and local ambiguous writes.

[Browser results](verification/picked-image-browser-2026-09-28.json) confirm that shared images decode after the first owner leaves, local preserved images and originals still decode, late unused results are revoked, and the last released image no longer decodes. There were no page errors or external network requests. The fixture explicitly releases its own source and deliberately preserved test image only after assertions; production does not use that fixture cleanup.

Captured fixture images: [Chromium](verification/picked-image-chromium-2026-09-28.png), [WebKit](verification/picked-image-webkit-2026-09-28.png). These show controlled test pixels, not app screenshots or physical-device approval.

The browser bundler initially hit sandbox `spawn EPERM`; the same network-isolated local fixture passed with the permitted process-launch scope. This was a tool restriction, not a product failure.

The new ownership check is registered in the existing package scripts and quality runner. The full scan was not rerun. Overlapping assertion totals are not a release-readiness percentage.

## Retained boundaries

- This does not instrument post, profile/onboarding, event, service, report, verification, or direct-story screen/draft ownership. Their already delivered cancellation/error protections remain unchanged.
- Preserved local history images intentionally outlive runtime leases. This delivery does not decide when the last durable or cross-process reference disappears, nor delete old or ambiguous files.
- Story retries, pending publication journals and shared final event images require their existing reference/recovery rules; this chat cleanup must not be copied into those flows without that ownership handoff.
- Physical picker permissions, OS process death, storage pressure and memory behavior remain T08/T19/T20. Live Supabase behavior remains separate evidence in A06.
- A04 stays partly delivered. Its remaining work is recorded only in `PLAN.md`.

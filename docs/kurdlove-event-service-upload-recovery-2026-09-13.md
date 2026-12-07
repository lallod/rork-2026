# Event and service image upload recovery

Date: 2026-09-13. Thirteenth bounded local package, continuing P01/R08, with one visually discovered P03 translation correction.

## Findings and implementation

The twelfth report reproduced the early event/service upload defect using actual helper source and isolated transport: two signing failures produced two different uploaded paths and no cached result. This is historical isolated evidence, not a live storage incident.

Create Event and Create Service Profile now use the shared account-bound resumable composer uploader. A mounted form retains asset IDs before asynchronous work. Event identity is owner/bucket/URI; service identity additionally includes logo, cover or gallery. The same photo in different service slots has separate identity. Gallery identity does not depend on position, so removal/reinsertion/reordering can reuse the existing asset while preserving current payload order.

The existing resumable uploader reconciles uncertain file/metadata responses against a stable owned path. It uses pinned credentials, account/component guards, no upsert and no uncertain rollback deletion. JPEG/size checks and approved, undeleted, exactly owned asset validation remain in place. Completed-upload cache behavior is preserved. API and server authorization remain responsible for publication-time access/moderation validation, including when a previously acknowledged result is reused from the form cache.

Publication receives existing media asset IDs without waiting for signed display URLs. Event's existing API already maps the created event. Service's API instead constructs a provider from payload URLs, which are empty for asset-only uploads. The service form now retains the confirmed provider ID, reads the provider through the existing read API, and only then caches hydrated photos and navigates. A failed read after confirmed creation opens the existing provider by ID without pretending the create failed or issuing another create. Late responses after account departure do not cache or navigate.

Safe existing English/Sorani retry text replaces raw upload errors in these two forms. Legacy/local branches remain intact. No backend, RPC, RLS, schema, account/provider or production-content change was made. No deployment, native build order, commit or push.

Screenshot review found a separate translation-rule precedence bug: the generic remaining-count rule intercepted `49 spots left` before its specific translation, leaving the English word `spots`. The specific singular/plural rule now runs first. Zero, one and 49 are covered through the actual text translation entry point; the Sorani browser flow asserts the complete visible translation.

## Limits and remaining work

- Form text, selections and upload IDs are still in memory only. This is same-mounted-form recovery, not durable drafts or recovery after reload/process death. Existing local/demo storage is not a promise of durable selected blob URLs.
- Service RPC has no stable client action-ID contract. An unknown create acknowledgement can still be unsafe to resubmit. The existing warning directs users to check their services first. Media reuse does not make service creation exactly-once across retries/clients.
- No reference-aware abandoned-media cleanup, encrypted draft persistence, backup/deletion retention or atomic parent/media server transaction is added.
- File metadata validation is not cryptographic content attestation. Deployed policies, moderation races, real storage, native picker/lifecycle and authenticated staging acceptance still require their separate tests.
- Old exported event/service upload helper functions remain for compatibility. The two active creation forms no longer use them. No blanket claim about every media caller is made.
- P03 still needs review: the Sorani event fixture shows Latin month/AM-PM formatting and the service gallery screenshot retains the English `Map` label. P04 still includes long service-name truncation and oversized creation headers. These observations are recorded, not declared fixed by the photo checks or general text assertions.

## Verification

- **96/96 new isolated cases PASS**, `scripts/event-service-upload-recovery-check.cjs`. Actual uploader/account/storage/resume code and actual extracted submit handlers run against in-memory transport and decoder fixtures; zero backend requests. Platform labels exercise branches, not installed iOS/Android apps.
- Coverage: four image targets, pre-async identity, lost file/metadata acknowledgement, offline reconciliation/retry, invalid asset state, slot validation/isolation, unchanged post/story keys, partial batches, gallery reorder/remove/readd, absent images, legacy/local branches, excessive gallery count, no raw error leakage, account/unmount departure, hydrated-only service cache, failed/stale post-create reads and Sorani rule precedence.
- The first suite run had two fixture assumptions wrong: local Event stores its photo in `cover`, and legacy Event calls its separate HTTP uploader. The fixture/assertions now preserve those actual contracts. The full 96-case rerun passes.
- Existing composer **55** and creation-draft **66** cases pass. The generic ad-hoc output summarizer initially expected the publication suite's results under the wrong property; this was not an application/test failure. The complete master run below is the final regression evidence.
- Media integrity, implementation integrity and TypeScript/lint passed after wiring. An old implementation guard required the replaced event helper name; it now checks the account-bound event-media path, with companion slot/resume guards retained. New tests are registered in default master scan and settings/account CI.
- Initial browser probes assumed selected web images use data URLs; this Expo picker returns blob URLs. Assertions now accept either local representation, still verify persisted URI equality and decoded image pixels, and never substitute an unrelated network image. Initial English/Sorani/compact reruns passed before the final Sorani fix; final-build evidence follows below.
- **12/12 focused browser runs PASS on the final fixture export**: event photo creation/detail/delete, service logo/cover/two-photo gallery creation/detail/removal, and event/service draft cancel/discard, at Sorani RTL 390 x 844, English 390 x 844 and English 360 x 640. Four selected and 84 skipped per run. These use disposable local data, not authenticated Supabase or physical devices.
- Screenshots: `rork-2026-main/expo/.tmp/event-service-upload-recovery/{ckb-390x844,en-390x844,en-360x640}/`, plus the existing creation-draft evidence folder. Selected English/Sorani event detail, service image slots/gallery and compact review screenshots were inspected. Actual image sources decode; service gallery order follows RTL without swapping the stored list. `agent-browser` is unavailable; the repository's existing Playwright suite was used.
- Fresh normal web export PASS with demo/E2E access disabled and authentication required. **71/71 explicitly selected signed-out routes PASS** at 390 x 844, without captured page errors or horizontal document overflow. These are entry/access checks, not authenticated staging acceptance.
- **85/85 default local master stages PASS**, with **34 other registered stages unrun by the runner**. Evidence: `tmp/master-scan/2026-09-13T17-57-18-711Z-0165f3fe/results.json`. Includes final artifact checks, i18n inventory/coverage, TypeScript/lint, the new 96-case suite, and existing publication/media/account regressions. Browser checks above ran separately.
- Focused `git diff --check` PASS; the five checked new/untracked implementation/test/report files have no trailing whitespace. The `supabase` tree remains clean. No existing app/admin or previous-package changes were reverted.

## Source identity

Base HEAD: `69f658380854e2dad909d1345e044c22c5ed9fb8`. Extensive previous uncommitted work is retained; results apply to this local working tree, not the base commit alone or a new remote CI run.

Final normal entry: `entry-a2c63e6e6f4964c45e35efa5c73752a6.js`, 8,148,375 bytes. SHA256: `F9EBE558ADD34A2897587BDFC1F9F7B752895921B8096B750BA7A5E7ACDC739E`.

The normal export replaces the temporary fixture export. The existing missing Sentry organization/project warning remains; disabling automatic upload for local builds does not configure that provider. Temporary browser servers closed. The preexisting port-8098 server was not restarted; `/welcome` returned HTTP 200. No native binary or physical-device test was run.

## Next bounded step

Follow-up: the [fourteenth package](kurdlove-report-draft-safety-2026-09-13.md) reproduces and addresses the form issues below. That report records current verification and the still-open private-evidence transport/recovery work. The paragraph below is the historical handoff from package thirteen.

Continue P01/R08 with the reporting form, then the other unprotected draft surfaces. Current `app/report.tsx` has direct `closeReport -> goBackOrReplace`, no `useUnsavedChanges`, and React-state-only submission/picker guards. This is a source observation; reproduce cancel/back and delayed-account/picker behavior before changing it. Private report evidence must not be put into the public-media helper or a generic persistent draft journal.

Service idempotency/server contracts, durable sensitive drafts, Private/Followers enforcement, the approved Dating design, complete Sorani/native formatting, admin language tools, staging/provider evidence and physical-device acceptance remain on the canonical plan.

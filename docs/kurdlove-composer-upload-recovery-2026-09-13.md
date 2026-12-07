# Composer image upload recovery

Date: 2026-09-13. Twelfth bounded local package, continuing P01/R08 and the audience-visibility part of P02/R09.

## Findings and implementation

The separate Create Post / Create Story form previously cached only acknowledged upload results. Its random-path image helpers waited for URL signing before returning the asset ID. A lost signing response could therefore cause another upload on retry. The eleventh report records the isolated two-path reproduction; that is historical probe evidence, not a second live reproduction in this package.

The active Supabase composer now retains a stable asset ID before the first asynchronous operation, keyed by expected owner, bucket and selected image URI. Each mounted form owns the map. A fixed owner/asset JPEG path and the existing resumable storage helper reconcile the original file and metadata after lost responses. Uploads use `upsert: false`; this path never deletes uncertain media as compensation. Photo sanitization remains in the existing converter, with JPEG MIME and a positive integer size up to 5 MB checked before reuse/upload.

The uploader pins credentials to the starting account, checks component/account currency, and verifies owned, approved, undeleted asset metadata and its exact bucket/path before returning. Publication receives media asset IDs without waiting for signed display URLs. Post URL placeholders preserve array positions; the existing API uses those positions to attach asset IDs and stores null media URLs. The completed-upload cache still avoids repeating earlier images in a partial batch. Reordering or removing/readding a selected URI reuses its asset while preserving the current attachment order.

A separate isolated pre-fix probe found that a story marked Private still uploaded and called creation. The existing unsupported-visibility guard now applies to stories as well as posts, before upload/API calls. It reports that private/followers-only publication is not yet available and keeps the draft. This contains accidental public publication; it does not implement private stories or change backend access rules.

Story navigation now carries only `storyId`, including after display-read failure. It no longer places image URLs, caption or profile fields in the route or forces a full-page web reload. The viewer's existing cache/read path resolves content. Upload failures show a bounded retry message instead of raw database/provider errors. New UI/error text has Sorani entries.

## Deliberate limits

- Upload identity is held in memory for the current mounted composer. It is not a durable draft journal, does not survive process death/reload/new form, and cannot recreate a lost selected photo. Direct stories from Feed/Profile retain their separate durable ID-only recovery mechanism from packages 10/11.
- No new local persistence of tokens, signed URLs, image bytes or draft text is introduced. Existing in-memory selected URIs and form text remain until unmount.
- Abandoned server objects/metadata may remain. This package does not add reference-aware cleanup, deletion/backup retention, atomic parent/media publication or multi-client exactly-once guarantees.
- Exact path/MIME/size checks are not cryptographic content attestation. Native file behavior, deployed storage/RLS, moderation races and positive/negative authenticated staging flows remain unverified here.
- The old exported post/story helper APIs are retained for compatibility/static coverage; the active composer no longer imports them. Other creation/upload surfaces are not silently claimed fixed.
- Private/Followers remains unsupported in the Supabase publisher. The client stops unsafe attempts; server enforcement and full feature implementation remain open.
- No backend/schema/RLS/RPC, admin-account, provider or real-content changes. No deployment, commit/push, native build order or public release.

## Verification

- **55/55 new isolated cases PASS** in `scripts/composer-image-upload-recovery-check.cjs`. Actual uploader, stable-ID, account, shared storage and resumable source run with in-memory storage/auth transport and decoder fixtures. Form cases execute the actual extracted submit callback. No backend requests.
- Coverage includes stable pre-async IDs, both buckets, lost file/metadata responses, failed reconciliation and warm retry, six prewrite failure boundaries, account/unmount departures, invalid stored/decoded metadata, conflicting assets, final-read failure, owner/URI/bucket isolation, partial batches/reordering, private-story containment, safe messages and ID-only navigation. Platform labels in isolated cases are branch-fixture coverage, not installed iOS/Android tests.
- Initial isolated run: 54 PASS, one test-realm array-prototype comparison failure. The assertion now compares host arrays converted from the isolated VM; behavior expectations were not weakened. Full rerun: 55 PASS.
- Existing creation-draft **66**, publication-confirmation **62**, and publication-account **94** cases PASS after wiring. Their composer uploader adapter preserves existing injected upload hooks; the new suite exercises the real uploader separately.
- `pnpm implementation:check`, `pnpm rork:check` and the media-upload integrity suite PASS. The latter now explicitly checks composer stable IDs, pinned resumable calls and both bucket entry points. The new suite is registered in the default master scan and settings/account CI chain.
- Initial i18n scan found one untranslated metadata error label. It was translated without exclusions; complete `pnpm i18n:check` rerun PASS: 3,088 active catalog-visible app/backend sources, 407 dynamic examples, zero missing. Generated inventories refreshed. Catalog coverage is not human linguistic approval.
- **9/9 focused browser scenario runs PASS** on the final fixture export: composer photo submission/viewer/deletion and post/story draft cancel/discard at English 390 x 844, Sorani RTL 390 x 844 and English 360 x 640. Three selected, 85 skipped per run. The earlier English run also passed before the metadata-label translation; it is superseded by the fresh English rerun. These tests use disposable local data, not authenticated Supabase acceptance.
- Screenshots: `rork-2026-main/expo/.tmp/composer-upload-recovery/`, `.tmp/direct-story-recovery/*/composer-published.png`, and `.tmp/creation-draft-safety/`. English and Sorani composer/viewer screenshots and compact English composer were inspected. Photos render; ID-only navigation retains the local detail cache. `agent-browser` is not installed, so the repository's existing Playwright suite is used.
- Fresh normal web export PASS with demo/E2E access disabled and required authentication enabled. **71/71 explicitly selected signed-out routes PASS** at 390 x 844, with no captured page errors or horizontal document overflow. These are entry/access checks, not signed-in staging acceptance.
- **84/84 default local master stages PASS**, with **34 other registered stages unrun by the runner**. Evidence: `tmp/master-scan/2026-09-13T17-26-41-730Z-87b1daad/results.json`. This includes the new 55 cases, existing publication/story/verification regressions, TypeScript/lint, source/i18n checks and the final normal-artifact secret/project-origin check. Browser checks above ran separately.
- Focused tracked-file `git diff --check` PASS; the five new/untracked implementation/test/report files checked have no trailing whitespace. The `supabase` tree remains clean. Preexisting app/admin and previous-package edits are retained.

## Source and artifact identity

Base HEAD: `69f658380854e2dad909d1345e044c22c5ed9fb8`, with previous uncommitted work retained. Results describe the local working tree, not that commit alone or a new remote CI run.

Final normal entry: `entry-fd533587fb394805a7eb5a6b499b5b3c.js`, 8,149,409 bytes. SHA256: `53A9723AAEB4812B536F350B24F0650D2BF0993E84034A49901D55B00EB2B9D1`.

The normal export replaces the temporary fixture export. The existing missing Sentry organization/project warning remains; disabling automatic upload for local builds does not resolve provider setup. Temporary test servers closed. The preexisting port-8098 server was not restarted; `/welcome` returned HTTP 200. No native binary or physical test was run.

## Next-surface probe

Follow-up: the active event/service forms described below are now addressed by the [thirteenth package](kurdlove-event-service-upload-recovery-2026-09-13.md). The probe and next-step text here retain the historical state at the end of package twelve.

Both `lib/supabase/eventMedia.ts` and `serviceMedia.ts` still allocate a random path and await signing before returning. A fresh isolated probe of each actual helper plus the real draft cache injected two signing failures: **two distinct uploaded paths and zero cached assets for each surface**. Upload/decoder/signer transports were fixtures; **zero backend requests**. This confirms the remaining client retry defect, not a live storage incident. Their payload/slot contracts must be reviewed before applying the composer pattern to them.

## Next bounded step

Continue P01 with the reproduced event/service upload failures, including service logo/cover/gallery slots, then remaining draft lifecycle work. Durable sensitive drafts, service idempotency, server atomics/cleanup, Private/Followers enforcement, approved Dating polish, admin language tools, staging/provider evidence and physical iPhone/Android acceptance remain open.

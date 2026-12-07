# Early direct-story upload recovery

Date: 2026-09-13. Eleventh bounded local package, continuing P01/R08 of the physical-test plan.

Follow-up: the [twelfth composer package](kurdlove-composer-upload-recovery-2026-09-13.md) addresses the separate post/story form's early upload/signing retry gap within its mounted lifetime. The open-finding descriptions below preserve this report's earlier state; durable composer drafts and other upload surfaces are not claimed complete.

## Scope and implementation

Direct photo stories from Feed/Profile now persist the planned request and asset IDs **before** decoding or uploading the photo. Version-two records derive a fixed owner/asset JPEG storage path. Retries retain the original IDs, including after a lost acknowledgement from local persistence. Version-one completed-upload records remain readable in the existing project/account key namespace; a retry cannot reinterpret their version.

The recovery sequence checks the original story, then the original asset and exact storage object. A lost response after file upload or metadata insertion is reconciled against the same IDs/path. If the file exists but the metadata does not, the same file can be attached without decoding or uploading a second photo. Upload uses `upsert: false`. Uncertain writes are not compensated by deleting potentially committed media.

The upload reuses the existing resumable media helper and pins its Supabase client to the original account. A story-specific optional validator checks JPEG MIME, positive integer size and the 5 MB limit before upload/metadata and when reusing stored metadata. Existing verification callers keep their previous contract. The ordinary image converter still validates and sanitizes newly selected photos to JPEG.

Publication no longer waits for a signed display URL. It uses the durable asset ID; the viewer resolves its own display URL. A subsequent read/signing/cache failure cannot repeat a confirmed creation write. The resolver still checks owner, request, asset, caption, approved/deleted/expiry status and, for version two, the derived path before publication. It does not bypass RLS.

The UI retains an early failed attempt instead of opening a fresh picker. Immediate Retry and a later Continue in the same mounted scope reuse the available in-memory photo. After a restart, if the server never received the file, the ID-only journal cannot recreate its bytes: the user receives a translated message explaining that the photo must be selected again. Explicit local removal then allows another selection. Recovery remains user-initiated; mounting/reading the journal does not publish automatically.

## Limits and remaining work

- The journal contains only version, owner ID, request ID, media asset ID and timestamp. No image, device URI, caption, signed URL or token is written to it. AsyncStorage is not encrypted.
- Records survive ordinary logout for their original owner. The 24-hour retry window is not an automatic deletion TTL. Backup/restore, account deletion, native process death and long-term retention remain separate acceptance work.
- Process death before server file persistence still requires selecting a photo again. This is an explicit unavailable state, not complete offline draft persistence.
- Exact object-name and metadata checks are not a cryptographic image-content attestation. Deployed storage/RLS, moderation races, server uniqueness and multi-device concurrency still require staging tests. The local tests do not establish universal exactly-once publication.
- Explicit removal deletes only the local attempt. It does not delete a published story or its media. Reference-aware cleanup of abandoned server files/metadata needs a separate lifecycle contract.
- The general create-post/story form still calls `uploadSupabaseStoryImage`, which creates a fresh path and awaits signing before returning. Its earlier upload/signing gaps and durable text/media draft recovery remain open. Services and other forms are also outside this package.
- A bounded probe of that actual legacy helper plus `reuseDraftUpload` reproduced two distinct upload paths and zero cached assets after two signing failures. Upload/signing were fixtures, with zero backend requests. This is an open finding in the other entry point, not a failed test of the new direct-story uploader.
- No backend/schema/RLS/RPC, admin, provider or real content changes; no deployment, commit, push, native build order or public release.

## Verification

- **38/38 new isolated cases PASS** in `scripts/story-upload-recovery-check.cjs`. Actual journal, resolver, direct-story, storage and resumable/account helper source runs against in-memory storage/auth/API transport fixtures. Photo decoding and the create-story API adapter are fixtures; no backend requests are sent.
- Cases cover local persistence failure/lost acknowledgement, lost file/metadata/story responses, separately loaded runtimes after upload, missing original bytes, nine account-departure boundaries, invalid file metadata, conflicting assets, expiry, local removal, version-one compatibility, version mismatch, display failure, repeated taps, separate requests and warm Continue after Not now.
- **42/42 existing direct-story cases** and **44/44 journal cases PASS**. Their upload fixture now models a planned stable asset ID; the acknowledged-upload restart case injects failure after upload rather than during the newly added preflight. No assertions were removed. The shared verification-recovery suite also PASS.
- **24/24 component browser combinations PASS**, plus busy/hidden/no-remove checks. Actual recovery notice, localized controls, icons and fonts; mocked providers, external requests blocked. English/Sorani, light/dark, normal/error at 320/360/390 pixels. Targets meet 48 x 48 bounds, with no overlap/overflow. Results/screenshots: `.tmp/story-recovery-ui/`. Inspected Sorani dark 320 and English light error 390.
- New tests are included in the default master scan and the settings/account CI command. Runtime error-text classification includes the missing-photo message, with a scanner regression. Source inventory regression PASS; generated translation inventories were refreshed.
- **6/6 focused app browser scenario runs PASS** on the final fixture export after the warm-Continue correction: Feed and Profile upload, render the photo through an ID-only route and delete their fixture story. English 390 x 844, Sorani RTL 390 x 844, English 360 x 640; two cases selected and 85 skipped per run. This is ordinary local story regression coverage, not a Supabase restart acceptance test. Screenshots: `rork-2026-main/expo/.tmp/direct-story-recovery/`. Inspected Sorani Feed and compact English Profile.
- A fresh normal web export PASS with demo/E2E access disabled and required authentication enabled. **71/71 explicitly selected signed-out routes PASS** at 390 x 844, with no captured page errors or horizontal document overflow. These are access/entry checks, not signed-in Supabase acceptance.
- The first full master scan returned 82 PASS and one ERROR from an outdated literal guard that still required `uploadSupabaseStoryImage` in direct-story code (`tmp/master-scan/2026-09-13T16-58-01-115Z-9c3360d2/results.json`). It now checks the resumable call, planned-ID persistence, story bucket/path and pinned asset/client contract; the behavior suite verifies execution order. `pnpm implementation:check` PASS after correction. No runtime assertion was removed.
- **83/83 default local master stages PASS** on the complete final rerun, with **34 other registered stages unrun by the runner**. Evidence: `tmp/master-scan/2026-09-13T17-00-56-696Z-5828ddc8/results.json`. This includes the new 38 cases, existing 42/44 story cases, verification recovery, image safety, i18n, TypeScript/Expo lint and the final normal-artifact secret/project-origin check. Browser checks above were run separately.
- Focused tracked-file `git diff --check` PASS; nine new/untracked implementation/test/report files have no trailing whitespace. The `supabase` working tree remains clean. Existing unrelated app/admin and previous-package work is retained.

## Source and artifact identity

Base HEAD: `69f658380854e2dad909d1345e044c22c5ed9fb8`, with previous uncommitted work retained. Results describe the local working tree, not that commit alone or a new remote CI run.

Final normal entry: `entry-d0493c9d65ef179596a0d3daaadbf491.js`, 8,147,876 bytes. SHA256: `8254DC72B3654F29526A4D1387B0D54A2BDEC572802AD9353215CCE4D9DCD0BB`.

The normal export replaces the temporary fixture export. The existing missing Sentry organization/project warning is not resolved by disabling automatic upload for local test builds. Browser tests use the existing Playwright tooling because `agent-browser` is not installed. Temporary fixture servers closed. The preexisting port-8098 server was not restarted; `/welcome` returned HTTP 200. No native binary or physical test was run.

## Next bounded step

Review and close the general create-post/story form's early upload/signing gaps using its caption/media draft contract, then the remaining unsaved forms. Keep backend atomics/idempotency, Private/Followers, reference-aware cleanup, approved Dating polish, admin language tools, staging/provider evidence and physical iPhone/Android acceptance open in the canonical plan.

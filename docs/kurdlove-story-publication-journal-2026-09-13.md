# Durable direct-story publication recovery

Date: 2026-09-13. Tenth bounded local package, continuing P01/R08 of the physical-test plan.

Follow-up: [eleventh package](kurdlove-story-upload-recovery-2026-09-13.md) adds version-two planned IDs before direct-story upload, exact-path file/metadata recovery and publication without a signed URL. Version-one records remain readable. The evidence and early-upload limits below describe the tenth package's historical state.

## Scope and behavior

Direct photo stories started from Feed or Profile now retain an account- and Supabase-project-scoped publication record after the upload helper has returned its acknowledged media asset. The record contains only version, user ID, request ID, media asset ID and creation timestamp. It does not contain the photo, device URI, signed URL, caption, name, avatar or session token.

On a later mount, the original account can choose Continue or remove the local recovery entry. Reading the journal, mounting the app and opening the story picker never automatically publish. A new photo cannot silently replace an unfinished attempt. Corrupt records and storage-read errors have explicit recovery states, rather than being treated as an empty queue.

Before continuing, the client validates the durable record, binds it to the attempt's owner/request/asset, and uses the existing account-pinned API client. It first reads the original story ID and owner. An existing active, approved, unexpired matching photo story is opened without another creation write. A conflicting, deleted, moderated or expired returned row is not overwritten or recreated.

If the story is absent, the client checks the 24-hour retry window and the original owned, approved, non-deleted `story-media` asset, then submits the same story ID. No second upload or new story ID is generated for a restored attempt. The existing story creation/readback contract is retained; no server deduplication behavior was added.

Failure to persist the recovery record stops before publication. Failure to remove it after an acknowledged story does not convert success into a failed publication. On the next continuation, the original story is looked up again. A stale confirmation for an explicitly removed record is rejected.

Feed and Profile share a compact recovery row with 48-pixel targets, translated text/accessibility labels, disabled busy state and normal/error/hidden states. Sorani uses the existing translation and font components. Removal requires confirmation and removes only the local entry, not the uploaded asset or any published story.

## Storage contract and limits

- AsyncStorage is not encrypted. The minimal identifiers and timestamp remain locally until successful cleanup, explicit removal or storage erasure. The 24-hour limit is a retry window, not an automatic deletion/retention policy.
- Entries use one key per request, scoped by project origin and owner. Distinct requests do not rewrite a shared queue. This is not a cross-runtime compare-and-swap primitive or a universal exactly-once guarantee.
- The journal deliberately survives ordinary logout for its original owner. Another account/project does not enumerate it through the app's recovery reader. Backup/restore, account deletion, process termination and native persistence still need their planned platform/privacy acceptance tests.
- Recovery begins only after `uploadSupabaseStoryImage` returns, including its signed-URL step. Lost file/metadata/signing acknowledgements before that point are not solved. The short interval between upload acknowledgement and journal persistence also remains outside durable coverage.
- Only direct blank-caption photo stories from Feed/Profile are included. Story creation through the general post form, posts with text/media, services and other drafts do not acquire durable recovery through this package.
- Client clock skew affects the retry window. Server-enforced lifetime, cleanup, moderation races and authoritative ownership remain server responsibilities.
- RLS can hide a deleted/moderated row. In that case the same-ID insertion must be rejected by the existing database contract; these local tests do not prove deployed RLS, uniqueness, trigger behavior or multi-device races. No read bypass or backend change was made.
- Existing lower-level upload/account and OS permission-dialog boundaries remain as documented in the ninth package. Do not interpret the recovery UI as proof that every SDK/native asynchronous transition is isolated.

## Verification

- **44/44 new isolated behavior cases PASS.** Real journal, resolver and direct-story source modules run with limited in-memory storage/API fixtures. Coverage includes separate runtime reload, lost server/local acknowledgements, storage failure, owner/project separation, mismatched attempt IDs, explicit removal, corrupt records, expired attempts, invalid assets, changed stories and stale account confirmations.
- The first fixture run failed because the AsyncStorage test double lacked the default export required by the transpiled module. The fixture was corrected and negative assertions were strengthened to require the intended error. All final 44 cases pass; the initial failure was not a production-storage finding.
- **24/24 component browser combinations PASS**, plus busy/hidden/no-remove checks: English/Sorani, light/dark, normal/error at 320, 360 and 390 pixels. The fixture renders the real recovery component, localized controls, translations, icons and Rudaw font, with provider state mocked and all external requests blocked. Buttons meet 48 x 48 minimum bounds; labels/icons fit without overlap or horizontal overflow. Screenshots and results: `.tmp/story-recovery-ui/`. Inspected Sorani dark at 320 and English light error at 390.
- **6/6 focused app browser scenario runs PASS** on a fresh fixture export: Feed and Profile upload, view the rendered photo through an ID-only route and delete their local fixture story. English 390 x 844, Sorani RTL 390 x 844, English 360 x 640. Each run selects two cases and skips 85. This is regression coverage of ordinary story creation, not an authenticated Supabase restart test.
- New behavior tests are registered in the default local master scan and settings/account CI command. The visual fixture is separately runnable with `node scripts/story-recovery-visual-check.cjs`.
- Sorani catalog coverage, dynamic examples and active-string review PASS. The first review identified two already translated runtime error messages inside an error-selection array as unclassified. They now follow the existing explicit runtime-fallback classification, with regression assertions; no general exclusion was added. Generated translation inventories were refreshed. Catalog coverage is not human/native language acceptance.
- Fresh normal web export PASS with demo/E2E access disabled and required authentication enabled. **71/71 explicitly selected signed-out routes PASS** at 390 x 844, with no captured page errors or horizontal document overflow. These are entry/access checks, not signed-in Supabase acceptance.
- **82/82 default local master stages PASS**, with **34 other registered stages unrun by the runner**. Evidence: `tmp/master-scan/2026-09-13T16-32-06-310Z-297dd3ec/results.json`. This includes the 44 new journal cases, 42 existing direct-story cases, TypeScript/Expo lint and the normal-artifact secret/project-origin check, which ran after the final normal export. Browser checks above were run separately.
- Focused tracked-file `git diff --check` PASS. The `supabase` working tree remains clean. Existing app/admin and previous-package changes are retained; they are not all changes from this tenth package.

## Source and artifact identity

Base HEAD: `69f658380854e2dad909d1345e044c22c5ed9fb8`, with earlier uncommitted work retained. Results describe the local working tree, not that commit alone or a new remote CI run.

Final normal entry: `entry-8449e67f4c2d1ffc78735b6d7708d790.js`, 8,145,223 bytes. SHA256: `3BBB002C87D82D75EBEE8B35A15C3B63084334AEBEFBC908F654CE5A12C20B35`.

This normal export replaces the temporary fixture export. Automatic Sentry upload was disabled for local exports only; the existing missing organization/project warning remains unresolved. Temporary browser-test servers closed. The preexisting port-8098 server was not restarted and `/welcome` returned HTTP 200. No native binary or physical test was run.

## Changed implementation

- `rork-2026-main/expo/lib/stories/storyPublicationJournal.ts`: versioned per-request storage and strict local validation.
- `rork-2026-main/expo/lib/stories/storyPublicationRecovery.ts`: pinned-owner story/asset reconciliation.
- `rork-2026-main/expo/lib/stories/directStory.ts`, `useDirectStory.ts`: persisted acknowledgement, explicit continuation/removal and stale-callback guards.
- `rork-2026-main/expo/components/StoryRecoveryNotice.tsx`, Feed and Profile: compact recovery controls.
- `rork-2026-main/expo/lib/i18n/soraniManual.ts`: recovery messages and accessibility labels.
- `scripts/story-publication-journal-check.cjs`, `scripts/direct-story-recovery-check.cjs`, `scripts/story-recovery-visual-check.cjs`, runner and root package command: focused regressions and integration.
- `scripts/i18n-source-inventory.cjs`, its regression test and generated `docs/i18n/` inventories: runtime error-text classification.

## Remaining work and next step

P01/R08 remain partial. Next local work should cover the earlier upload/signing boundaries and then other unsaved forms using their actual data/retention contracts. Atomic post/media creation, service-RPC idempotency, Private/Followers enforcement, approved Dating polish, admin language tools, staging/provider evidence and physical iPhone/Android acceptance remain open in the canonical plan.

No backend/schema/RLS/RPC, provider, admin account or real content was changed. No deployment, commit, push, native build order or public release occurred. Existing unrelated local changes were retained.

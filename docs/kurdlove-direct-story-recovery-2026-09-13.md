# Direct-story recovery from Feed and Profile

Date: 2026-09-13. Ninth bounded local package, continuing P01 of the physical-test plan.

Later follow-up: [the tenth package](kurdlove-story-publication-journal-2026-09-13.md) adds ID-only durable recovery after acknowledged direct-story upload. The memory-only limitations below describe this ninth package's historical scope; earlier upload failures, other forms and native/staging acceptance remain open.

## Reproduced problems

Three probes against the previous direct-story helper failed: retry after a lost creation response created another story, a display-read failure prevented opening an acknowledged story, and a late read could update cache/navigation after the initiating account departed. These were isolated client probes, not production writes.

Feed and Profile also duplicated their picker/publication callbacks. Their web action menu used a native Alert API that did not open the chooser in the browser. The previous browser scenario only asserted an enabled story button; it did not exercise the upload or deletion promised by its name.

## Implemented

- Both entry points use one account-bound hook. Picker, native menu and submission locks are synchronous, preventing repeated starts before React rerenders. Old callbacks cannot update the new account's busy state or resume its upload.
- Each selected photo has one request ID, acknowledged upload result and acknowledged story ID. Supabase retry reuses the existing account-pinned creation API and its exact-ID/owner reconciliation. A successful upload is not repeated merely because the creation response was lost.
- After a confirmed write, display/cache failures open the existing story by ID; they do not repeat creation. A fetched row must match the requested ID and owner before it enters the detail cache.
- Navigation carries only `storyId`, not signed media URLs, avatar URLs or profile metadata. Web uses the same router transition as native instead of a full document replacement.
- Uncertain publication offers retry of the same photo or inspection first. A legacy HTTP write with an unknown result does not offer a blind retry: its server contract has no client request ID. Local fixture stories use the same stable attempt ID.
- Web opens the device file chooser directly. iOS keeps the camera/library action sheet with translated labels; Android keeps its camera/library/cancel menu. Story buttons expose disabled/busy state.
- Sorani includes the new recovery explanation and the missing story-load error text.

No backend/schema/RLS/RPC, provider, admin-account or real-content change occurred. Nothing was deployed, committed or pushed.

## Verification

- **42/42 new isolated cases PASS.** Coverage includes lost responses, same-attempt concurrency, acknowledged write followed by read/cache/navigation failure, account departure at each asynchronous boundary, stale native menu/retry callbacks, A-to-B-to-A transitions, picker cancellation/error, ownership mismatch and the legacy retry boundary.
- TypeScript and Expo lint PASS. The suite is registered in the default master scan and the settings/account CI command. Actual helpers/hooks run with limited in-memory API, React and platform fixtures; these are not PostgreSQL/RLS, native picker or multi-device tests.
- Fresh fixture export: **6/6 focused browser scenario runs PASS**, Chromium. Feed and Profile each upload a photo, open an ID-only URL, verify a rendered image and locally stored owner row, then delete that row. Runs: English 390 x 844, Sorani RTL 390 x 844, English 360 x 640. Each selects two scenarios and skips 85; the full 87-scenario suite was not rerun.
- The first Profile browser attempt failed because the shared URL helper sampled after a fixed 600 ms. The new upload scenarios now wait up to 15 seconds for the same required story URL. All image/ownership/delete assertions remain. This corrected a timing flaw in the test, not a Profile failure hidden by removing assertions.
- Screenshots: `rork-2026-main/expo/.tmp/direct-story-recovery/<language>-<width>x<height>/`. Inspected English Profile and Sorani Feed at 390 x 844, plus English Profile at 360 x 640: image renders, top actions and translated text fit, and RTL placement is preserved.
- **81/81 default local master stages PASS**, with **34 other registered stages unrun by the runner**. Evidence: `tmp/master-scan/2026-09-13T15-50-35-969Z-9456b4ec/results.json`. The first full scan passed 80 stages and failed only the missing Sorani story-load phrase; the complete rerun passes after adding it.
- Fresh **normal web export PASS**, with demo/E2E access disabled and required authentication enabled. **71/71 explicitly selected signed-out routes PASS** at 390 x 844, with no captured page errors or horizontal document overflow. These are public/protected-entry checks, not signed-in feature acceptance.
- The subsequent normal-artifact secret/project-origin check PASS: `tmp/master-scan/2026-09-13T15-56-06-570Z-31e67e6a/results.json`. The earlier full scan's artifact check covers the preceding export; this separate check ran after the final normal export completed.
- Focused tracked-file `git diff --check` PASS. The `supabase` working tree remains clean. Existing changes in app/admin and earlier packages are retained; they are not all changes from this ninth package.

## Source and artifact identity

Base HEAD: `69f658380854e2dad909d1345e044c22c5ed9fb8`, with existing uncommitted work retained. These results describe the local tree, not that commit alone or a remote CI run.

Final normal entry bundle: `entry-051de36d93049dc5183126884bb1f7cc.js`, 8,133,507 bytes. SHA256: `AF79CBA00D64444D235AE0298D4EC7013E500C144AE4DBAFCC298B43C1CFF82D`.

The normal export replaces the temporary fixture export. Automatic Sentry upload was disabled only for local exports; the existing missing organization/project configuration warning is still unresolved. No signed native build or physical-device run occurred. The preexisting local server on port 8098 was left running; temporary browser-test servers close after their checks.

## Reviewed server boundaries, unchanged

1. `supabase/migrations/202608050003_onboarding_media_service_fixes.sql:65` defines `create_service_profile_with_offerings` with 12 parameters and no request ID. It uses the authenticated owner and creates its related service rows within one database function. A client-only retry ID cannot provide idempotency. Define a separate owner/request uniqueness and reconciliation contract, including identical-payload validation and same-request concurrency tests.
2. `supabase/migrations/202607100011_content_write_guards.sql:130` defines the post-media guard. It requires a non-deleted approved parent with an active real author and, when an asset ID is supplied, a non-deleted asset with an active real owner. This trigger alone is not an asset/post-owner equality check. Merely staging a non-approved post in the client would conflict with that contract. Atomic parent/media publication needs a reviewed transaction/RPC, with ownership, RLS, notifications, moderation and existing direct-write compatibility considered together.
3. These are repository migration observations, not proof of current deployed definitions. No SQL was authored or executed in this package. Staging contract verification remains required.

## Remaining work

- **P01/R08 remain partial.** Direct-story attempts are memory-only and scoped to one mounted entry instance. Leaving, reload, process death, another entry instance or device is not durable recovery or universal duplicate prevention.
- Upload/signing failures before an acknowledged upload result may leave partially completed media. Durable account-bound operation IDs and reference-aware cleanup require the remaining media contract; never delete an asset merely because a retry failed.
- The account guard follows the existing mounted React account identity. It does not prove isolation for independent runtimes, SDK-internal auth transitions or every lower-level picker permission alert.
- Native OS permission/camera/gallery cancellation, backgrounding, keyboard/safe-area behavior and physical iPhone/Android acceptance remain untested here. The local browser uses fixtures, not authenticated Supabase publication.
- Atomic post/media writes, idempotent service creation, private/follower audience enforcement, other unsaved forms, approved Dating polish, admin language tools, provider/staging and Sentry configuration retain their open status.

Next: agree the durable account-bound recovery/storage contract and separately review the necessary server changes. Other local-only plan items can continue without publishing or changing the single admin/MFA setup.

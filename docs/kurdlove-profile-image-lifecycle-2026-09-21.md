# Package 53: Picker And Profile Image Lifecycle

Date: 2026-09-21. Part 1 of the three-part execution plan. Focused locally verified; Part 1 remains open.

## Implemented

- Failed multi-image preparation releases completed private previews that were never transferred to the caller. Successful results remain owned by the consuming form. Explicit selected-source references are preserved.
- Camera/library outputs require valid positive integer dimensions within the existing 2048-pixel target. Rejected private outputs are released before the existing picker error is shown.
- Profile generation validates probe and variant dimensions, creates variants sequentially, releases the probe and cleans partial sets on failure. Sequential conversion bounds simultaneous jobs and avoids cleanup while sibling conversions are still pending; native performance has not been measured.
- Successful profile variants transfer to the V2 uploader. Its finally block releases local variants after success, byte/hash/upload/finalization/signing errors or account departure, without changing remote compensation rules.
- Compression retries track their own generated images and release them on success or failure. The variant source is retained until the uploader finishes.
- The existing narrow native/web cleanup helper is reused. No directory sweep, durable-image deletion, remote erasure, backend change or new user-facing copy was introduced.

## Verification

322 focused behavior checks passed:

| Suite | Cases |
| --- | ---: |
| New profile image lifecycle | 50 |
| Edit profile safety | 52 |
| Creation draft safety | 66 |
| Media image safety | 63 |
| Direct story recovery | 42 |
| Report draft safety | 49 |

The new suite exercises actual picker/profile/cleanup source with controlled filesystem, decoder, account and transport adapters. It covers failure at each conversion/read stage, deferred conversion, original-source protection, account departure, unsuccessful compression, finalization uncertainty and cleanup denial. These are isolated tests, not live storage or physical-device acceptance.

TypeScript, lint, media-upload integrity, package-script integrity (316 scripts across 10 packages), master-runner self-tests and active-app language review passed. Inventory/catalog coverage passed: 3,121 identified active user-visible sources, zero missing within that scope. Existing translated dimension-error copy is reused.

The new suite is registered as `active-app:profile-image-lifecycle-check` and master stage `profile_image_lifecycle`. No new full master scan was run. Restricted subprocess/directory access initially blocked two tool self-checks; authorized retries passed without relaxing the checks.

Final unsigned JavaScript exports passed with required authentication and demo/E2E auth disabled. Output: `tmp/profile-image-lifecycle-final`.

| Platform | Entry hash |
| --- | --- |
| Web | `e95a6f708bb01673717cf60c1bb1b680` |
| iOS | `e4cf4ea09b7814edd9290f38ce36e75f` |
| Android | `992ba47044dedc817981e880aad4e1a4` |

The existing Sentry organization/project warning remains open. No fresh browser matrix, authenticated staging, signed build or physical-device tests were run; this package changes no layout.

## Remaining Work

- Successful picker previews still need lifecycle tracing through consumers, stale callbacks, navigation, discard and persisted drafts. This package deliberately does not delete previews after a successful handoff.
- Shared final-image reference ownership, cross-runtime coordination, unsent/live draft persistence and administrative reconciliation remain open under Part 1.
- Library-internal render resources and process termination without a returned URI are not handled by this cleanup.
- Cleanup is best-effort and preserves ambiguous paths. It is not a secure-erasure guarantee.
- Native memory/latency, file lifetime, process death, reinstall and low-storage behavior still require device tests.
- Nothing was committed, pushed, published or submitted to stores.

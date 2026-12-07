# Publication confirmation and media retry

Date: 2026-09-13. Sixth bounded local package in the remaining-work plan.

## Scope

- Creation forms for posts, stories, events, questions and service profiles now distinguish an acknowledged create from a later read/cache failure. An acknowledged ID opens the existing detail screen; it does not show a false "not saved" message and leave another create as the recovery action.
- The event client API preserves the acknowledged event ID when response enrichment fails. Database schema, RPCs, policies and server functions are unchanged.
- Unknown create outcomes use honest English/Sorani wording: content may have been saved, check own content before retrying. The draft remains in memory.
- Supabase image uploads that returned successfully are retained by original URI and media slot in a form/account-scoped in-memory map. Retry reuses their media IDs. Post/service batches record each successful image, so a later image failure does not discard earlier results. Original device URIs remain in the form.
- Story selection, camera, submit validation and disabled states enforce exactly one image. Removing it enables replacement. Posts retain the existing six-image picker limit.
- Late success/failure after account change or unmount cannot navigate, show an alert or update the new account's form. Existing synchronous submit/picker locks remain.
- Translation scanning now excludes only the direct cache-key argument of `reuseDraftUpload`, with audited exclusions, and recognizes `super(...)` messages in classes extending `Error`. Regression assertions retain all nine publication-warning occurrences and the error-constructor text in the translation inventory.

No backend/admin changes, real user writes, deployments, commit or push are included.

## Verification

- 62/62 new isolated source-callback/API/helper regression cases pass, covering read/cache failure after acknowledged creation, unknown writes, stale responses, partial batches, correct media-ID order, replaced images, separate form caches and story limits.
- Visual Sorani inspection found an untranslated `Story` submit label despite a passing initial scan. It now has an explicit translation, source regression and rendered-button assertion. This is one reason catalog coverage alone is not visual/language acceptance.
- The previous 66 creation-draft cases continue to pass. The new suite is registered in the default local master scan and the settings/account CI chain.
- TypeScript and Expo lint pass after the final application edit. Translation inventory, dynamic coverage and font checks pass after correcting the scanner classification; the final master run repeats these on the final dictionary.

### Browser evidence

The full English Chromium suite passed 86/86 on the completed publication/media changes, before the final one-entry Sorani `Story` translation was added. The initial five English draft cases, six Sorani-mobile cases and five desktop cases also passed. The screenshot review nevertheless found the untranslated button. A fresh fixture export and focused reruns verify that final correction: **6/6 Sorani cases at 360 x 740** (five creation drafts plus story creation/deletion), and **5/5 English draft cases at 1366 x 900**. Do not treat the initial matrix as proof that the untranslated button was already correct.

Fresh English-mobile and Sorani-mobile story screenshots were opened for inspection. The final Sorani image confirms the localized submit button and fitting dialog controls. Local evidence: `rork-2026-main/expo/.tmp/creation-draft-safety/{language}-{width}x{height}/`; these ignored screenshots are not automatically included in Git.

The browser scenarios use local fixture content and the checked-in photo, not live database mutations. They assert one-photo disabled states, removal/replacement and discard/cancel behavior. Read/cache/network fault injection is covered by source callback tests, not by claiming those faults were reproduced against a live provider.

### Final artifact and scan

Normal web export passes with `RORK_WEB_SMOKE_ALLOW_DEMO_ACCESS=false`, `RORK_WEB_SMOKE_ENABLE_E2E_AUTH=false`, and `RORK_WEB_SMOKE_REQUIRE_AUTH=true`. The fixture artifact was replaced; no publication or remote CI run is implied.

- Main bundle: `entry-cff4d9204cd62c67c3df737e3603fe7b.js`.
- SHA256: `5FA6F155C5A904C6B61B2A46189D54AEFE0F0C90DF05C9A73FF6BAE050113340`.
- Existing missing Sentry organization/project configuration remains open; automatic source-map upload was disabled for local checks.

All **71/71 signed-out route checks pass** on that normal artifact, with no captured page errors or document-width overflow. This verifies unauthenticated boundaries/rendering, not signed-in provider behavior.

Final default local master scan: **78/78 stages PASS**, **34 other registered stages unrun** by that runner. Browser checks above were executed separately. Evidence: `tmp/master-scan/2026-09-13T01-10-18-663Z-1c47ac55/results.json` and sibling `summary.md`. The final run includes the 62 new publication cases, all 66 existing draft cases, translation/font checks, TypeScript/lint, account/auth/media regressions and local readiness checks. `git diff --check` passes. No remote CI, deployment, native-device or live-provider acceptance is implied.

## Explicit remaining risks

This is not universal idempotent publication or durable recovery:

1. Posts and stories do not yet have a stable client create ID. A server commit followed by a lost response is still unknown. The service RPC has no client request ID either. The new wording reduces false certainty, but a deliberate retry can still duplicate content.
2. Post creation writes the post row and its media rows separately. Media-row failure after the post insert is a partial write, not covered by the acknowledged-complete fallback. It needs an atomic/idempotent contract and reconciliation.
3. Questions retain their existing client-action ID behavior for the same submission. It is not a universal cross-device or durable draft guarantee.
4. The upload cache records only successfully returned helper results. Upload/metadata success followed by a signing error or lost response can still require reconciliation. The cache is lost on unmount/process termination. Abandoned assets need reference-aware retention, not blind deletion.
5. The older non-Supabase media path and the separate direct-story entry point do not receive this form-scoped cache. Independent-runtime uniqueness, request credential pinning across every creation API and live RLS parity remain separate work.
6. Navigating to a known ID does not assert public visibility or moderation approval. Existing detail queries and permissions remain authoritative, including their loading/error states.
7. Browser fixtures and mocked fault injection are not native camera/keyboard/back-gesture, real-network, staging, provider-delivery or production acceptance. No claim of full launch readiness is made.

## Next bounded work

Continue R08/R01 by specifying and implementing stable publication IDs, pinned account requests and reconciliation for post/story/service unknown outcomes, with backend contract changes reviewed separately. Also retain the existing plan's remaining language/RTL work, native acceptance and approved Dating design. Do not mark those complete based on this package.

# Package 40: browser event-cover lifetime

Date: September 21, 2026. Local app changes only. No backend, provider settings, real-user data, commit/push or publication changes.

## Fixed

Submitted local events could retain a browser `blob:` reference whose underlying image disappears when the object URL is revoked or the document closes. Retaining the URL in the recovery journal does not retain its bytes.

Before a new local submission receives its frozen payload, a web blob cover now passes through the existing image decoder/sanitizer and is converted to a self-contained JPEG data URL. The same resulting bytes are used in the form, recovery journal and published local event. No image conversion runs on the already-pending confirmation path, so the original event ID and exact submitted payload remain unchanged.

- The existing decoder checks image signatures, declared type, dimensions and byte limits. The additional persistence step requires JPEG output, a nonempty image within 5 MiB and consistent base64 byte length.
- Conversion/read failures produce localized English/Sorani feedback, leave the form editable and do not create a recovery record or event. The user can select the cover again.
- A 30-second deadline releases the form on a stalled conversion/read. Late decoder results cannot start a new read; a pending FileReader is aborted and its handlers detached. The underlying decoder itself has no cancellation API here.
- Immediate submission locking prevents duplicate conversions. Account departure prevents late results from changing the screen, creating a journal or publishing an event.
- Cleanup still removes only the recovery record. The independently stored cover on an already-created event is preserved. No files or existing event records are deleted, rewritten or migrated by this package.
- Live event upload and native file handling are unchanged. Remote URLs and existing data URLs are not fetched or rewritten by the new helper.
- Selected device/blob/data covers now display a translated "Selected photo" placeholder instead of their raw URI or a misleading character counter. A labeled 48-point remove control clears the selection only while editable; it cannot change a pending submission or run after account departure. Normal URL replacement and the image preview remain available. Setting the text inputs' minimum width to zero fixes clipped field contents in the narrow RTL form.

## Focused Verification

- `node scripts/local-event-cover-check.cjs`: **34/34 PASS**. Actual helper and form callbacks cover successful conversion, unchanged references/native branches, invalid output, read/decode errors, timeouts, account departure, duplicate press, stable pending retry, live-flow isolation and guarded cover removal. An actual local journal/event-store fixture confirms reload and draft cleanup preserve the published cover.
- `node scripts/local-event-cover-visual-check.cjs`: **4/4 PASS**. Actual React form, existing web image sanitizer, Expo web decoder, FileReader and real browser object URLs. The test revokes the original URL after an uncertain local write, confirms the same event without another write, remounts the form and verifies saved image dimensions and red/green canvas pixels. Expired references and non-image bytes are rejected. Both flows also remove/reselect the cover, check localized selected-photo labels, hide raw encoded text and verify a 48-point, on-screen remove button that becomes disabled on submission. English/light/390px and Sorani/dark/320px screenshots were captured; the final Sorani preview and selected-photo field screenshots were visually inspected. No horizontal overflow, page errors or outbound requests.
- Browser auth, storage and navigation are isolated fixtures. The preview uses an HTML image adapter, not the native Expo Image component. This is not physical-device or authenticated production acceptance.
- Regressions: **63/63** recovery cases, **28/28** publication cases, **66/66** creation-draft cases, **15/15** recovery browser scenarios and **8/8** publication browser combinations PASS.
- TypeScript/lint and Sorani inventory/font checks PASS on final source in the completed master scan. The catalog has zero missing classified active-user texts (3,111 active sources); this is not a human linguistic review.
- New root command `active-app:local-event-cover-check` and local master stage `local_event_cover` keep the regression in the repeatable suite.
- Screenshot/results directory: `.tmp/local-event-cover/`.

## Still Open

1. **Next: native temporary image lifetime.** Persist selected iOS/Android photos using a bounded, app-owned storage design, with owner/project scope and reference-aware cleanup. Do not delete a file while either a submitted journal or published event may reference it. Do not assume browser inline storage solves native row-size constraints.
2. Legacy saved blob references cannot be reconstructed after their bytes disappear. This package prevents the problem on new web submissions; it does not silently change an uncertain old submitted snapshot. Confirmed absence already unlocks explicit reselection and resubmission.
3. Journal expiry, confirmed account deletion/restart, orphan handling, backup/reinstall and large native storage records still require a separate lifecycle contract. Logout and a local deletion request alone are not permission to erase recoverable content. No automatic destructive TTL was introduced.
4. Unsent typing, live drafts, multi-runtime transactions and the other open release-plan items remain open. Browser inline covers remain plaintext origin-local storage and are subject to quota or user-cleared storage; this is not a backup guarantee.
5. Intermediate object URLs allocated by the existing shared web image sanitizer need their own ownership/release review. This helper does not revoke the original picker URL, which may still be used by the form. The interrupted preliminary scan is not evidence of completing that cleanup or any native storage lifecycle.

## Final Evidence

A preliminary auth-required web export passed 71 signed-out routes. Its master scan was deliberately interrupted to incorporate the selected-photo UI improvement and the narrow-input layout correction; that run is not final evidence. No orphan scan/build processes remained before the fresh final build.

Fresh final-source normal Expo web export with authentication required and demo/E2E access disabled: **71/71 signed-out routes PASS**.

Final default local master scan: **112/112 PASS**, `testSimulation: false`; **34 other stages unrun** by the runner. Evidence: `tmp/master-scan/2026-09-20T22-52-39-870Z-eedaf61c/results.json`, completed `2026-09-20T22:59:28.880Z`. These stages include static native/store-readiness checks, not native builds or physical/store acceptance. All 27 focused browser scenarios (4 new, 15 recovery, 8 publication) were rerun after the final layout correction outside the master runner.

Artifact secret checks cover raw and decoded text in two JavaScript bundles with zero supplied known-secret comparison values. They do not certify native binaries, history, image/font metadata, runtime injection, arbitrary obfuscation, endpoint data flow or credential validity. No deployment occurred.

Normal main bundle: `entry-ee940242649cba4ee6cb830dc2316f34.js`, 8,228,060 bytes, SHA256 `E07A1F81ECCA3CF5D0D9E6E337DDFBFDC4A68CF9C8BCF92E81A5568381E363BA`.

| File | SHA256 |
| --- | --- |
| `rork-2026-main/expo/lib/events/localEventCover.ts` | `271B02753EC7B1E57EF9860C0510FA73E57F032492955A2A5A6AC468910487A7` |
| `rork-2026-main/expo/app/create-event.tsx` | `DB0901DD775ADD478E4D489DEC57C36D9688F259A3C0C04F89AF270788DECF79` |
| `scripts/local-event-cover-check.cjs` | `D5A7705760695E83F7F623ADAE8B7FC1985F324D638A4A59D5A3DCEC924CDF25` |
| `scripts/local-event-cover-visual-check.cjs` | `DB6EF230E5803D1D09F074F717AA55641F7B64A3FE71434F38A688B552C59C27` |

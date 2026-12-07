# Profile Draft Completion After Explicit Repair

Date: 27 September 2026. Client-only continuation. No backend changes, real-account writes, publication, commit or push.

## Reproduced Defect

After loading a damaged profile-setup draft, the editor correctly disabled its local autosave. Explicit removal then replaced the damaged copy with an empty, account/project/mode-bound reset record. Completing the profile from the still-open editor nevertheless raised a cleanup warning: its old storage session still held the rejected load.

Four newly added checks reproduced this before the fix: the web/iOS/Android storage paths and the actual `saveProfile` handler with mocked profile saving. Initial result: 44/48 pass, four failures for the expected false warning.

## Change

- Normal setup completion first follows its existing exact-snapshot cleanup path.
- If that fails, it can read-only acknowledge a strictly validated, already-empty reset record for the same account, backend and mode.
- The check remains under the existing scoped lock/queue, five-second deadline, account guard and account-deletion-marker checks. It never rewrites the reset record or re-enables the failed editor.
- A newer nonempty draft, missing/plain unproven marker, malformed data, foreign identity, future version, unavailable storage, timeout or expired/deleted account still fails visibly.
- Manual deletion confirmations cannot use this fallback. They remain single-use and tied to the exact reviewed bytes.
- Current form entries, server profile handling, photos, navigation, consent and UI layout are unchanged.

## Verification

- **50/50** profile-draft repair/completion source cases pass, including **21 new cases**. They execute the actual storage module and the actual screen save handler in isolated fixtures. Added coverage includes deletion arriving during a read, a stalled five-second check and late completion with no write.
- **15/15 selected scan groups** pass: scan/secrets policy, script checks, registration safety/cleanup, profile draft safety/cleanup/repair, settings/account safety, auth mutation safety, routes, config, runtime, secrets, and Expo TypeScript/lint. The other 210 registered groups were not rerun in this continuation.
- **5/5 mobile-browser contexts** pass against the final export: WebKit 390x844 English/light and Sorani/dark; Chromium 320x568 Sorani/light and 393x851 English/dark; WebKit 844x390 Sorani/light. Existing damaged-copy confirmation, current-text preservation, fresh autosave, reload, all four setup steps and real two-tab conflicts are covered. No actual server writes occurred. English and 320px Sorani confirmation screenshots were visually inspected.
- Normal **web/iOS/Android exports** pass with demo/E2E auth disabled. These are JavaScript/Hermes exports, not signed native builds or physical-device acceptance. The existing Sentry organization/project configuration warning remains open.

Evidence:

- `tmp/master-scan/2026-09-27T15-43-43-932Z-2ae2ffc8/results.json`
- `tmp/profile-draft-completion-mobile-2026-09-27/results.json`
- `tmp/profile-draft-completion-export-2026-09-27/metadata.json`
- Web entry: `378ec354a7b0d91ad13f52cc13b9d585`
- iOS entry: `e3a4d31b04d6c3ace6e635ccd7d98eb5`
- Android entry: `709eb89fe1c7d1044dcec3ac26f13081`

The browser regressions do not perform successful profile saving against a real provider. The false-warning fix is verified by the source-handler fixture; real-provider/native acceptance is separate.

## Legacy Inventory and Next Work

The [legacy setup inventory](kurdlove-legacy-setup-draft-inventory-2026-09-27.md) now records all five historical revisions found for this module, both old key formats and their sensitive fields. Neither old format proves its originating project; the anonymous registration format also lacks a verified owner. No real stored payload was opened. Inventory is complete for these setup formats, **not** migration/recovery or every app storage format.

Next local review: current sensitive storage and platform backup configuration, followed by a justified encryption/migration design. Legacy recovery needs independently verifiable provenance; repeatedly scanning the same old fields cannot establish it. Marker retention/compaction, real staging/provider checks, physical storage/process-death tests, operator/legal setup and wider app/admin release gates remain open. This package does not mark the whole app release-ready.

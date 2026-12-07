# Registration Draft Safety and Settings Documents

Date: 27 September 2026. Local app changes only. No backend configuration, database writes, publication, commit or push.

## Completed Changes

1. Registration drafts now use a versioned, backend-project-specific record. The old unscoped key is detected without opening, importing or deleting its contents. A translated notice explains that older data remains separate.
2. Reads validate the record identity, revision, field types, size and exact allowed field names. Broken, foreign and unsupported records are preserved and block autosave instead of being treated as empty.
3. Writes copy only known registration fields. Passwords, tokens and obsolete photo fields cannot enter the new stored payload. Current web clients coordinate through scoped browser locks; exact-snapshot comparisons reject stale-tab writes. Platforms without usable web locks continue in memory with visible feedback.
4. Cleanup leaves only a revision marker with no registration fields. Stale tabs cannot recreate a retired record. Lost write acknowledgements require an exact persisted-value match; uncertain failures stop further automatic writes.
5. Restoration is bounded to five seconds and cannot replace newer typing or a new route choice. Unfinished drafts restore on the normal registration URL after reload. Obsolete policy acceptance is not restored. Password recovery and ordinary login do not autosave over registration data.
6. Successful authentication is no longer reported as failed because local draft cleanup failed. Cleanup is bounded, account-guarded on the Supabase path, and followed by an honest translated notice when needed.
7. Seven settings destinations use the same validated HTTPS origin and known document paths as welcome/registration. Missing configuration uses the existing public-site default; malformed explicit configuration fails visibly. Web documents open without an opener/referrer; native opening failures remain visible. Settings routes remain private.
8. English-only public content is disclosed in Sorani settings. Link text wraps, targets stay at least 48 points high, and the legacy-draft notice has a theme-aware readable color.

## Verification

- 27 new isolated storage/auth-completion cases, 15 auth-presentation cases, and 42 public-document cases pass. Tests run actual extracted source with controlled storage/network substitutes, not real accounts.
- [20 selected local scan groups on final source](../tmp/master-scan/2026-09-27T13-05-35-765Z-fbef426b/results.json) pass. 201 other groups were not run in that selection. This covers type/lint, translation inventory, buttons/routes, auth/session/provider/recovery contracts, storage, settings safety and documented store boundaries. The catalog check covers 3,271 active user-visible source texts with zero missing translations; this is inventory coverage, not native linguistic acceptance.
- [Final draft/settings browser results](../tmp/registration-draft-final-mobile-2026-09-27/results.json): five contexts pass with WebKit/Chromium, English/Sorani, both themes, 320/390/393-point portrait and 844x390 landscape. They cover corrupt data preservation, legacy isolation, reload restoration, real cooperating-tab conflicts, notice contrast and 35 document openings. All remote requests are intercepted; no real writes occur.
- [Final auth-flow regression](../tmp/registration-auth-post-review-2026-09-27/results.json): 16 contexts pass, including 150% browser text, registration steps, birthday selection, rejected signup/login/recovery, consent and 128 document openings. Together, 21 final-source browser contexts pass. This is not successful real signup or native acceptance.
- [Final web/iOS/Android exports](../tmp/registration-draft-post-review-export-2026-09-27/) pass with normal auth paths and demo/E2E flags disabled. These are local JavaScript/Hermes packages, not signed installs. The existing Sentry organization/project warning remains.
- Normal preview was checked at `http://127.0.0.1:8100/auth?mode=register`; [capture](../tmp/registration-preview-2026-09-27.png). Its temporary browser was closed, and the existing preview server was left running.

## Final Screenshots

- [Readable Sorani legacy notice, dark theme](../tmp/registration-draft-final-mobile-2026-09-27/webkit-390x844-ckb-midnight-legacy-notice.png).
- [Other-tab conflict feedback, 320-point Sorani](../tmp/registration-draft-final-mobile-2026-09-27/chromium-320x568-ckb-kurdlove-other-tab-conflict.png).
- [Settings terms link, 320-point Sorani](../tmp/registration-draft-final-mobile-2026-09-27/chromium-320x568-ckb-kurdlove-settings-terms.png).
- [Account-deletion document link in landscape](../tmp/registration-draft-final-mobile-2026-09-27/webkit-844x390-ckb-kurdlove-settings-delete-account.png).

## Findings Caught During Verification

- The first settings-link wrapper passed type checks but crashed during rendering because Expo Router's child slot received an array of styles. Flattening that specific style fixed the reproduced crash; source and browser regression coverage were added.
- Manual screenshot review caught a black legacy notice on the dark surface. Its color now follows the theme, with a browser contrast assertion of at least 4.5:1.
- A final lifecycle review found that a failed autosave could become invisible when newer typing replaced its effect. Storage failures now remain visible while the screen is mounted; completions after screen departure cannot update it. Both cases have regression coverage.
- The first translation run hit a transient generated-CSV file lock. A subsequent run exposed seven untranslated internal error strings; those now have Sorani translations and the complete coverage check passes.
- The secret scanner found an existing isolated API-browser fixture accessing its artificial token's storage key. Its exact filename was added to the existing test-fixture exception for the auth-storage architecture rule only. Actual secret-pattern scanning still applies, with policy tests proving it remains active.

## Still Open

1. The separate authenticated onboarding/profile draft lifecycle is addressed by [draft safety](kurdlove-onboarding-draft-safety-2026-09-27.md), [account-deletion cleanup](kurdlove-onboarding-draft-cleanup-2026-09-27.md) and [explicit damaged-copy removal](kurdlove-onboarding-draft-repair-2026-09-27.md). Encryption/backup protection and legacy handling remain open; this does not claim all draft types are complete.
2. [Registration cleanup](kurdlove-registration-draft-cleanup-2026-09-27.md) now adds explicit review/discard for current canonical project-bound records beside storage warnings, including damaged copies. [Retention rules](kurdlove-device-draft-retention.md) document the behavior. Unscoped legacy, contradictory identity and unsupported-format records are still preserved; there is no automatic import of identity or consent between environments.
3. Final public legal content, operator/country/support details and approved Sorani document translations remain release gates. Link tests do not establish legal-content approval or current live hosting.
4. Real signup, verification/recovery emails, Apple/Google providers, native external-browser return, OS storage pressure, restart, keyboard, password managers, large system text and screen readers require staging/physical acceptance. Local JS/Hermes exports are not signed native installs.
5. Wider app/admin, monitoring configuration and launch gates remain open in the three-part plan. The existing missing Sentry organization/project warning remains visible; nothing was published.

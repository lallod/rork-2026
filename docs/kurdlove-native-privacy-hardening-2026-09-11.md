# Native privacy hardening

Date: September 11, 2026. Continuation of the [blind-spot audit](kurdlove-blind-spot-audit-2026-09-11.md). These are local app changes, not a deployment or a claim of full release readiness. No database, provider settings, accounts, roles, credentials or MFA changed. The single existing admin is untouched.

## Implemented locally

### Supabase session persistence

- `rork-2026-main/expo/lib/supabase/authStorage.ts` is now the storage adapter used by the actual Supabase client.
- On native platforms, session/PKCE values are AES-256-GCM encrypted through the installed Expo Crypto API. AsyncStorage contains a versioned encrypted envelope, not the plaintext value. The 64-character key is kept separately in SecureStore with device-only, after-first-unlock accessibility and no biometric prompt on refresh.
- Encryption uses a fresh native-generated nonce for every write. Authenticated additional data binds a record to its logical storage key. Storage identifiers are hashed to valid SecureStore key names. Large UTF-8 session values do not depend on the native key store accepting a large JSON payload.
- Legacy AsyncStorage values migrate on access. The old value is removed only after the encrypted write succeeds; interrupted cleanup retries from the encrypted record. Temporary secure-store failures do not enable a plaintext fallback.
- Per-key operations are serialized. Sign-out writes a durable removed marker before deleting legacy data and its key, so an interrupted deletion cannot migrate an old session back into use.
- Missing device keys, malformed envelopes and decryption failures invalidate the local record and require a fresh sign-in. Temporary failures accessing the key store remain retryable. Native error contents and key material are not exposed in the user-facing error. That error is included in the Sorani dictionary.
- Web persistence is unchanged. This change does not claim to solve browser XSS or make browser local storage encrypted. Native encryption does not protect a running unlocked app from a compromised/rooted device, erase historical backups, or revoke server sessions by itself.

API basis: installed SDK 57 declarations and [Expo Crypto documentation](https://docs.expo.dev/versions/v57.0.0/sdk/crypto/). The existing `expo-secure-store` config plugin is already present; no dependency, signing or native provider configuration changed.

### Private export cache

- `rork-2026-main/expo/lib/privacy/personalDataExportCache.ts` manages only app-created `kurdlove-personal-data-*.json` cache files, including historical date-only and UUID-prefixed filenames.
- New filenames contain a creation timestamp and UUID. Cleanup is limited to matching direct-child File objects of the app cache. It never recursively deletes directories or touches user-saved copies in Downloads/Files.
- The retention period is **24 hours**. Cleanup runs on startup, foreground resume, before an export, and every five minutes while active. An open share is protected, and its completed/cancelled/error result receives a fresh in-process grace period.
- Files are not deleted immediately after the chooser returns: on Android that return does not prove the receiving app has finished reading. This follows the installed native sharing implementation; [Expo Sharing](https://docs.expo.dev/versions/v57.0.0/sdk/sharing/) documents a chooser API, not a completed-transfer acknowledgement.
- Partial files from a failed write are removed immediately when possible. Locked/inaccessible cache files are retried. Recent and future-dated files are retained to avoid premature deletion after clock changes; timestamp anomalies can extend retention.
- If the app is suspended/closed, cleanup cannot run at the deadline. Expired files are handled at the next available lifecycle sweep. After a process restart only the persisted creation/file timestamps are available, not the earlier in-memory share completion time. This is a bounded cleanup policy while the app can run, not an operating-system secure-erasure guarantee.
- Existing account-change checks still prevent opening an export that was fetched for a different signed-in account.

## Verification

- PASS: 28 isolated encrypted-storage cases, including real Node AES-GCM operations behind mocked Expo interfaces. This validates adapter behavior and authenticated encryption contracts, not physical Keychain/Keystore behavior.
- PASS: 19 isolated cache/lifecycle cases with a fake filesystem and clock; no real private files were accessed or removed.
- PASS: five existing account-bound export cases, now exercising the real cache helper with fixture file APIs.
- PASS: app TypeScript and lint after wiring the adapter and root cleanup lifecycle.
- PASS: all 19 explicitly selected local stages in `tmp/master-scan/2026-09-11T14-41-24-845Z-ecad54ca/summary.md` and `results.json`. This includes both new suites, the existing export/session/account-isolation regressions, auth/recovery contracts, script validation, network/media/monitoring checks, secret-pattern policies, current web artifact scanning, English/Sorani coverage, app TypeScript and lint. The other 81 registered stages were not rerun and are not counted as passed.
- The first two runs recorded 16/17 and 18/19 passing stages respectively. They caught an untranslated internal error and then a translation-inventory classification issue. The single shared public error is now an explicit Error-constructor source with Sorani coverage; the final run has no missing or unclassified active user-facing strings. Catalog coverage is not a human translation review.
- PASS: ordinary web export, followed by another web export after the final error-helper adjustment. The current build contains 3,962 modules, two JavaScript bundles and four icon-font assets. Test/demo auth was disabled; no upload or deployment occurred.
- PASS: local iOS and Android JavaScript exports, respectively 4,381 and 4,466 modules, under `tmp/native-privacy-export-20260911`. Command: `expo export --platform ios --platform android --max-workers 1 --no-bytecode --output-dir ../../tmp/native-privacy-export-20260911` from the active Expo directory. This checks native-platform module resolution and bundling, not native compilation, Hermes bytecode, a signed APK/IPA, Keychain/Keystore or device execution.
- The existing Sentry organization/project warning remains a configuration/release follow-up. Source-map uploads were disabled for these local builds. The web artifact secret check is pattern-based and does not prove native-binary or arbitrary-secret coverage.
- PASS: `git diff --check`; existing line-ending normalization warnings are not whitespace errors.
- Both new suites are default local master-scan stages: `supabase_auth_storage_behavior` and `personal_data_export_cache_behavior`. `pnpm active-app:privacy-storage-check` runs both plus the export-account tests, and is included in the existing `active-app:auth-session-check` release/CI command.

## Device checks before shipping

Use an ordinary account in staging and an SDK 57-compatible test build. Do not create or modify any admin account. These checks have **not** been performed in this local round.

1. Upgrade a staging installation with an existing saved session. Confirm it restores the same ordinary account without a surprise logout, and that the old plaintext session entry is gone. Inspect only storage presence/type; never copy tokens into logs or reports.
2. Close/reopen, background/foreground, reboot/unlock, refresh the session, and retry after airplane mode. Confirm valid sessions recover, unavailable secure storage produces a retryable state, and no plaintext fallback appears.
3. Sign out and sign in as another ordinary staging account. Confirm the old account stays signed out after a restart and no old profile/feed/chat state is displayed. Test an interrupted sign-out and an unavailable device key in an isolated native QA harness.
4. Test reinstall/backup restoration on both platforms. A key alone must not restore an account without its session data; ciphertext without its original device key must lead to fresh sign-in. Confirm the native backup exclusions produced by the existing SecureStore plugin.
5. Export on iPhone to Files and on Android to a receiving app. Open and validate the saved JSON. Repeat cancellation, a failed share target, long-open chooser, concurrent requests, and an account change before sharing.
6. Keep a test export beyond its retention deadline and reopen/resume the app. Confirm only the app's temporary export disappears; the saved copy, photos and unrelated cache files must remain. Repeat after force-closing/restarting and with a temporarily inaccessible cache file.
7. Repeat the critical screens in English and Sorani, including the new storage-error message. Native assistive technology, translation quality and device-specific dialogs are not established by source coverage.

## Store declaration review

Before the next App Store submission, verify the app-wide encryption answers against the final signed binary. `app.json` currently declares `ITSAppUsesNonExemptEncryption: false`; this round did not change that declaration. The installed Expo Crypto iOS implementation calls Apple's CryptoKit AES-GCM, rather than shipping a new custom AES implementation. Apple's [encryption documentation workflow](https://developer.apple.com/help/app-store-connect/manage-app-information/determine-and-upload-app-encryption-documentation) determines whether documentation is needed and when the exemption flag is appropriate. No legal classification or App Store Connect form was submitted here; the owner must confirm the final app's declaration, including its other dependencies.

## Unchanged release gates

Production parity, provider delivery, physical-device QA, backup restoration, signed store candidates, authenticated admin workflows and human Sorani review remain separate gates. Their earlier status was not rechecked or changed here. Nothing was published, committed or pushed.

# Package 41: native local event-cover persistence

Date: September 21, 2026. App-only implementation. No backend, provider, real-user data, commit/push, deployment or store submission changes.

## Implemented

New local event submissions on iOS/Android now use a Metro-native variant of `prepareLocalEventCover`. The form passes the initiating owner and current-account guard. Device/content/inline images go through the existing image decoder/sanitizer before their JPEG bytes are retained in the app documents directory, not the picker cache. Empty covers and remote URLs remain unchanged. Live uploads are unchanged.

- Owner and configured project origin are hashed into a dedicated directory; the sanitized image content hash identifies the final JPEG. Maximum retained image size is 5 MiB. Native journals store the short file reference, not inline image bytes.
- An already-managed cover must match the current owner/project path and content checksum. Missing/corrupt managed files fail without being silently replaced. Existing images are verified byte-for-byte and reused without overwriting.
- A uniquely named scratch file is written before moving it to the final destination with overwrite disabled. A lost move acknowledgement or another identical save is reconciled by reading the final bytes, not by creating a second logical cover.
- Account checks surround asynchronous work. The 30-second deadline releases a stalled form; late conversion cannot begin a disk write. An already-started native move cannot be cancelled. Its late result is not confirmed to the form; a final file that may exist is retained.
- Cleanup deletes only the exact scratch path successfully created by this invocation. The original picker image, final cover, directory and any possible journal/event reference are never deleted. A failed scratch creation does not authorize deletion of an existing file.
- The journal/publication sequence remains unchanged: durable cover first, frozen event payload, retained journal, then local event write. Pending confirmation does not regenerate or rewrite the submitted cover or ID.
- Web behavior is unchanged apart from accepting the additional scope argument. No screen layout, new visible text or backend contract was introduced.

## Verification

- `node scripts/native-event-cover-check.cjs`: **37/37 PASS**. Actual native helper with in-memory filesystem/crypto/decoder adapters; file/content/inline images, scope validation, owner/project separation, managed reuse after runtime reload, checksum failures, size/type limits, disk failures, scratch cleanup, failed-create ownership, lost acknowledgements, identical concurrent saves, stale accounts and late timeouts. The actual form callback is connected to the helper and existing journal/event-store fixtures to verify retained references across recovery and journal removal.
- Regressions: **34/34** web/base cover tests, **63/63** recovery tests, **28/28** publication tests and **66/66** creation-draft tests PASS: **191 cases**, plus the 37 new cases.
- `npx tsc --noEmit`, `npm run lint`, package-script integrity and master-runner policy tests PASS.
- `pnpm i18n:check` PASS: 3,111 classified active-user texts, zero missing. This is not human linguistic acceptance.
- Local Expo iOS and Android JavaScript exports PASS with authentication required and demo/E2E access disabled. Both emitted bundles contain the native cover implementation. `--no-bytecode` was used for inspectable JavaScript. These are **not** signed native binaries, device execution, native filesystem acceptance or store submissions.
- The export warns that Sentry organization/project configuration is missing and may fall back to environment variables. Actual Sentry delivery remains unverified; no provider configuration was changed.
- `git diff --check` PASS. An initial test-adapter URI-normalization error was corrected and all 37 cases rerun. An initially mistyped script-check command was rerun using the repository's actual `package-script-integrity-check.cjs` entry point.
- No fresh full master scan, web route matrix or browser screenshot matrix was run for this native storage-only change. Package 40's 112-stage result is historical, not a new package 41 result. The new `native_event_cover` stage and `active-app:native-event-cover-check` command are registered for subsequent full scans; the previously unrun 34 stages are not certified here.

## Export Identity

| Platform | Bundle | Bytes | SHA256 |
| --- | --- | --- | --- |
| iOS | `tmp/native-event-cover-ios/_expo/static/js/ios/entry-987889e39a7bec5497a5e5b748f69351.js` | 9,038,665 | `03ea1f3531a1572f25e060d19c5abfa371857abfd4f0b840908d10bf5cf37abf` |
| Android | `tmp/native-event-cover-android/_expo/static/js/android/entry-87e26cb162cf784b9ed703befc98380e.js` | 9,195,529 | `96f7494329ee457bbcd7a1b502dff493b2b22f8c6c9f6e63b3f3b2af6238ca13` |

## Remaining Work / Next

1. Reference-aware collection of unreferenced final covers and scratch files left by process death or failed cleanup. This requires coordination with in-flight saves, retained journals and the complete event store; a filtered display list or failed read is not proof a file is unused. No destructive sweep or TTL is enabled.
2. Journal expiry, confirmed account deletion/restart and a single coordinated cleanup lifecycle. Normal logout or an unconfirmed deletion request must not remove recoverable content.
3. Backup/reinstall, iOS container-path changes, app upgrades, device locking, native storage limits and real low-storage/process-death behavior. These documents-directory JPEG files are sandboxed but **not app-encrypted**; hashing scopes is not encryption. OS backup behavior is not yet certified. This helper is only for local event covers, not private evidence or verification photos.
4. Existing saved temporary references are not migrated or reconstructed. Recovery must never silently change an uncertain submitted payload. The shared sanitizer's intermediate image-file/object-URL lifetime is a separate open issue.
5. Durable unsent/live drafts, multi-process journal/publication transactions and the remaining functional, design, language, admin, staging and physical-device plan items remain open. P01/R01/R08 are not closed by this package.

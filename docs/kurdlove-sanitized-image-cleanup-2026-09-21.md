# Package 52: Private Sanitizer Output Cleanup

Date: 2026-09-21. Status: focused locally verified, not release acceptance.

## Changes

- The shared image sanitizer now releases its own conversion result in a finally block, after reading and validating the bytes, or when post-conversion validation fails.
- Native cleanup accepts only an immediate UUID-named JPEG inside the installed Expo image manipulator's cache directory. It never lists or sweeps directories, deletes source images, or touches durable event covers. Source aliases and ambiguous file references are retained conservatively.
- Web cleanup revokes the private output blob URL, preserving the caller's picker URL and fragment/query aliases. Inline data, remote URLs and unexpected result shapes are not revoked.
- Cleanup failure cannot replace the original validation error or turn valid image bytes into a failed upload. Unreadable/missing cache entries are tolerated.
- Image dimensions must now be positive integers within the existing edge/pixel limits. Negative, non-finite, fractional and nonnumeric dimensions no longer pass validation.
- No backend, account, provider or remote storage changes. No UI or translated text changes.

## Verification

371 focused checks passed:

| Suite | Cases |
| --- | ---: |
| Media image safety | 63 (57 new) |
| Final edge cases | 10 |
| Native event cover | 37 |
| Native event cover cleanup | 43 |
| Local event cover | 34 |
| Composer image upload recovery | 55 |
| Story upload recovery | 38 |
| Report media safety | 38 |
| Verification recovery behavior | 53 |

The media suite loads actual sanitizer/cleanup source with controlled native adapters. It covers source protection, path restrictions, corrupt output, deferred reads, cleanup failures and returned-byte survival. One case uses Node's real object-URL registry/fetch to check revocation and source preservation; this is not browser or native-device acceptance.

Final TypeScript, lint, upload/network integrity, active-app translation review and inventory/catalog portability passed. Translation coverage remains 3,121 identified active user-visible sources, zero missing within that identified scope.

Final unsigned JavaScript exports passed with required authentication and demo/E2E authentication disabled. Output: `tmp/sanitized-image-cleanup-final-v2`.

| Platform | Entry hash |
| --- | --- |
| Web | `037b65c76ec6977dfc3d0270cf4ea330` |
| iOS | `d4f2c10565e1d9bb0eb59cf8764f444a` |
| Android | `4abc2e9a0f76a2b4dc68125440b182fd` |

The existing Sentry organization/project configuration warning remains open. No fresh full master scan, browser route matrix, authenticated staging or physical tests were performed.

## Remaining Boundaries

- This handles the private result returned by the shared sanitizer only. Picker previews, profile-photo variants, and library-internal intermediate render URLs need a separate ownership/lifetime review. Failed conversions that never return a URI cannot be cleaned here.
- Cleanup is best-effort. Process termination or filesystem denial can leave cache artifacts. This does not guarantee secure erasure or zero retained bytes.
- Final shared images remain retained until authoritative references and cross-runtime coordination exist. A filename pattern alone is not ownership proof; this helper is called only for the result of the current private conversion.
- Administrative reconciliation, narrow RTL verification labels and the broader app/admin release plan remain open.
- Native file lifetime, container paths, process death, low storage and Blob behavior still require physical-device acceptance. JavaScript exports are not signed binaries.
- Nothing was committed, pushed, published or submitted to stores.

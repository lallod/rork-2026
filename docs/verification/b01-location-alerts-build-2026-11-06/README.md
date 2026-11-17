# B01: combined Android 122 preparation

Status: **BUILT_SIGNED_NOT_INSTALLED**, not accepted on a device.
This is evidence for the two existing B01 corrections, not a new task queue.

## Exact scope

Only these three product files differ from Android 121's recorded active sources:

- `app/onboarding-profile.tsx`: show resolved city/country and an explicit edit
  control; do not restart GPS automatically when editing.
- `app/story-viewer.tsx`: pass the existing translated acknowledgement label to
  four story-deletion result/denial alerts.
- `lib/ui/alerts.ts`: accept that optional acknowledgement label; retain existing
  behavior for callers that do not supply one.

[Source lock](source-lock.json) binds all 517 active source files, the exact
three-file delta and the build procedures. The candidate is copied to a separate
directory; the Android 121 build tree and APK are not overwritten. Only the
candidate's Android version code becomes 122.

The [70 location checks](../b01-location-gps-2026-11-06/local-fix.json) and
[110 alert/story checks](../b01-story-alert-localization-2026-11-06/quality.json)
are reused by matching the exact tested source hashes. Their successful
TypeScript/lint checks are preserved. Re-running unchanged code is not counted
as additional coverage.

## Build boundaries

[Preflight](preflight.json) confirms a separate native prebuild, 517 unchanged
active sources and the app's backup guards. Existing Google sign-in remains
configured; this is not a new sign-in acceptance. The build is pinned to staging,
payments and Apple sign-in remain off, and Sentry source-map upload is disabled.
No production, cloud build, email, purchase or store publication is involved.

[Build attempt 01](build-01.json) succeeded locally for `arm64-v8a` and `x86_64`.
It took 41 minutes 39 seconds because this separate directory also compiled the
native components; there was no failed build/retry or new product fix in this
round. [Bundle audit](bundle-audit.json) matches 412 bundled source files,
including all three changed files, against the candidate's source hashes. All
58 packaged native libraries pass the 16 KB ELF alignment checks, with no
duplicate library entries or historical diagnostic routes.

[Signing](signing.json) confirms the existing KurdLove certificate, unchanged
38 permissions, backup guards, a non-debuggable manifest and 16 KB ZIP alignment.
The existing signing key was read solely for this package through the established
Expo account. The encrypted temporary key file had a verified private ACL and
was removed after signing. No key rotation or provider setting changed.

The signed local package is `tmp/b01-location-alerts122-20261106.apk`,
101,283,613 bytes, SHA-256
`e25ab43bbb2e1a60adfacfdf1e8186330570e18b837e5ffb986f49502ffcaf52`.
This is a staging test package, not a store release or full readiness result.

The installed Android 121 and its natural-day story trial are deliberately not
replaced. The deadline remains **7 November 2026, 04:29:44 Europe/Oslo**.
There is no installation command in this build helper.

[Read-only postflight](postflight.json) confirms the installed APK is still 121,
all 517 old build sources are preserved, and all 119 table fingerprints match
the pending day fixture. Schema/security are unchanged. The 33 native main files
are byte-identical to 121; five native build configuration files differ only
in the intended version-code substitution. The new candidate's 517 sources and
all 517 active workspace sources also match their recorded hashes.

One local read-only comparison command had a JavaScript parenthesis typo before
executing; the corrected comparison and final assertions passed. This was a
command error, not an app defect or build failure.

## Installation boundary

After the existing [day-trial procedure](../b01-story-natural-day-2026-11-06/README.md)
has completed its actual observation, visual review and exact-fixture cleanup,
use its final completion receipt before replacing Android 121. Check the new
package's exact hash, signing identity, source lock and preserved old candidate.
Do not wipe app data or create another administrator/test account.

Native city/country display, its correction flow and EN/Sorani acknowledgement
still require observation in this package after installation. Simulated GPS does
not replace physical or iOS location acceptance. M1 remains open.

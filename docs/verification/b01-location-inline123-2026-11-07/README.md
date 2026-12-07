# B01: location-error placement native aftertest

Date: 2026-11-07. Scope: the previously implemented location-status placement fix.
This is evidence for the existing B01 criterion, not a new task queue.

## Candidate

Android 123 contains one changed product file, `app/onboarding-profile.tsx`,
relative to Android 122. Location errors now appear in the city-lookup section
instead of at the bottom of the entire profile form. They clear on editing,
retry, or successful resolution, independently of profile-save errors.

The [source lock](source-lock.json) binds the exact file to the prior
[125-test, typecheck, and lint result](../b01-location122-resolution-2026-11-07/completion.json).
Those unchanged checks are reused, not represented as newly rerun tests.
No new product-code changes were made in this aftertest.

The existing disposable native build directory was reused to avoid a full
recompilation. All 517 prior candidate files, its packager map, generated Gradle
file, and unsigned APK were archived under `tmp/b01-location-source122-20261107`
before reuse. The previously signed Android 122 APK remains unchanged.
Old candidate receipts still describe version 122; their preserved file bytes
are now in that archive, not in the reused build directory.

- [Local release build](build-01.json) succeeded in about 5 minutes 22 seconds.
- [Bundle audit](bundle-audit.json) matched 412 bundled source files against
  517 controlled files and checked native libraries for duplicates and 16 KB alignment.
- [Signing receipt](signing.json) confirms the existing certificate, unchanged
  permissions and backup guards, non-debuggable APK, and temporary-key cleanup.
- [In-place installation](native/install.json) preserved the app UID, data inode,
  original installation time, and ordinary member session. No uninstall or data wipe.

Signed APK SHA-256:
`397c294ebce85e98207da80bf4ef3f76de89a0ce06aada81fcdad105b3341449`.

## Observed Native Results

English, system text scale 1.0:

- `Oslo` without a country produces the validation message immediately below
  the city button. [Screenshot](native/en-validation-visible.png).
- Editing to `Oslo, Norway` removes the stale error.
  [UI evidence](native/en-edit-cleared-error.json).
- With emulator Wi-Fi and mobile data temporarily disabled, the service error
  appears in the same section and the input is retained.
  [Screenshot](native/en-offline-visible.png).
- Restoring connectivity does not silently retry. One explicit retry resolves
  `Oslo, Norway` and removes both the error and manual fallback.
  [Retained state](native/en-online-retained.json),
  [success](native/en-manual-retry-success.json), [result](native/english-result.json).

Sorani, system text scale 1.3:

- Validation and action labels are translated. The message wraps inside its
  section without overlapping the button or following content.
  [Screenshot](native/ckb-large-validation.png), [result](native/sorani-result.json).
- Editing clears the error. The longer offline message also fits, with input
  retained and no profile submission.
  [Screenshot](native/ckb-large-offline.png), [result](native/sorani-offline-result.json).

These are emulator visual and accessibility-tree observations. They are not a
spoken TalkBack/VoiceOver test, physical-device acceptance, or an iOS aftertest.

## Cleanup And Status

The [initial draft check](native/before-no-draft.json) showed no existing draft.
Only the new test draft, identified by its review timestamp, was removed using
the app's normal UI. See [cleanup](native/cleanup.json) and
[empty-draft confirmation](native/cleanup-no-draft.json).
English, original font scale, and original network modes were restored.

[Postflight](native/postflight.json) verifies the 119 staging tables, security
state, location permissions, settings, timezone, network modes, and controlled
source hashes. Android 123 remains installed, with the ordinary English feed
restored. No saved profile was changed.
The initial feed screenshot was a loading frame; the
[settled feed screenshot](native/final-feed-settled.png) is the accepted final view.

This closes the native location-error-placement remainder, superseding the
pending-aftertest note in the [manual city correction](../b01-city-lookup-cause-2026-11-07/README.md).
The next named B01 remainder is S06 stability/first-response observation;
recipient/account-switch boundaries and other named B01 criteria remain open.
Completed GPS, manual-city, Sorani, and story evidence is preserved.

No production, backend, admin, MFA, cloud-build, OTA, store, email, or purchase
change was made. Authoritative status remains [PLAN.md](../../../PLAN.md).

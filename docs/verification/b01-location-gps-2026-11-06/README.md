# B01: simulated position and visible city confirmation

Status: **LOCAL_TESTED_NATIVE_PENDING** for the correction below.
This records work under the existing B01 location criteria, not a new plan.

## Native observation in unchanged Android 121

- The existing ordinary staging account and installation were used. No profile
  submission, account creation, admin operation or app installation occurred.
- The emulator's default position was already `37.421998,-122.084000` but its
  last fix was too old for the app's five-minute fallback. An ordinary emulator
  GPS command returned OK without refreshing that timestamp.
- A temporary Android test provider supplied that same neutral emulator position.
  Foreground location permission was granted normally. The separate Google
  Location Accuracy prompt was declined; Google location sharing was not enabled.
- A fresh simulated fix reached Android's fused/passive location service. The
  app unlocked the following onboarding steps. This does not establish a real
  satellite fix or prove which coordinate fallback completed the operation.
- [Actual city section](05-resolved-location.png) reproduced a specific defect:
  after resolving the location, the app hid both city/country and the correction
  control. The result could not be checked before profile submission. The source
  confirmed that only the error/fallback editor was rendered.
- No profile was submitted to discover the hidden value, and private encrypted
  app storage was not read. Exact geocoding, primary GPS, approximate permission,
  physical-device and iOS acceptance remain open.

[Baseline](baseline.json), [temporary setup](setup.json),
[provider start](provider-started.json),
[Google accuracy declined](04-google-accuracy-declined.png).

## Narrow local correction

`rork-2026-main/expo/app/onboarding-profile.tsx` now shows the resolved city and
country, with a 48-by-48 edit target and an accessible translated name. Actual
place text is not automatically translated. Existing translated interface labels
are reused; no new catalogue entries or backend changes are needed.

Opening the editor does not automatically request GPS again. Editing invalidates
the old coordinates and in-flight request through the existing location flow.
The user can explicitly retry location or resolve the entered city as before.
Busy and departed-account guards remain in place.

[Exact source hashes and checks](local-fix.json): nine focused tests execute the
extracted real JSX/callback code, and all 61 existing location checks pass.
TypeScript and targeted ESLint both exit successfully. These are local tests,
not screenshots or native acceptance of the corrected app.

The installed APK is still Android 121. Its 517 preserved build files are
unchanged. The fix will be installed and visually checked only after the
[ongoing natural-day story trial](../b01-story-natural-day-2026-11-06/README.md).
That avoids invalidating the trial's exact candidate.

## Cleanup and retained boundaries

- The temporary GPS test provider was removed and shell mock-location permission
  restored to its prior default, not allowed. Android's historical log/cache can
  retain the neutral test fix; byte-identical OS logs are not claimed.
- The exact pre-test staging row and all 119 table fingerprints were restored.
  The pending natural-day story, schema and access controls remain unchanged.
- Location grants and recorded flags match this test's baseline. The previous
  permission trial's remembered accuracy flag is retained; no global reset ran.
- There was no profile draft before the test. The draft created by this test was
  reviewed and removed through the app's ordinary controls. The subsequent
  [no-draft screen](08-no-draft.png) and [returned feed](09-restored-feed.png) were
  visually inspected. The pending neutral day-trial thumbnail remains visible.

[Provider cleanup](provider-removed.json), [data restoration](data-restored.json),
[device restoration](device-restored.json), [postflight](postflight.json),
[final visual review](cleanup-visual-review.json).

No production, provider MFA, email, purchase, deployment, new administrator or
launch setting changed. B01/M1 remains open.

## Pending-trial source check

The closeout helper now distinguishes the exact documented local onboarding
change from the unchanged installed candidate. It still verifies all 517
preserved build files; 516 of 517 workspace files match the previous scoped
baseline and the remaining file must match both recorded old/new hashes.
Any other change is rejected. Time, data, APK and visual-review gates are unchanged.

[Closeout guard verification](closeout-source-checks.json) records 54 passing
isolated checks and a read-only comparison against the actual source files.
The earlier 39-check receipt remains historical evidence. This source check did
not operate Android, contact staging or complete the day trial early.

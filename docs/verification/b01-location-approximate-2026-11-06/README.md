# B01: Android approximate-location permission

Status: **PERMISSION_VERIFIED_VISIBLE_LOCATION_AFTERTEST_PENDING**.
This is evidence for the existing B01 location criterion, not a new task queue.

## Observed on Android 121

The existing ordinary staging member was used. Before testing, the app's normal
draft-review control confirmed no saved setup draft. Only this member's latitude
and longitude were temporarily absent; no profile was submitted.

- The native permission dialog was set to **Approximate**, then **While using
  the app**. [Screenshot](03-approximate-selected.png).
- [OS permission readback](approximate-grants.json) confirmed coarse access
  granted and fine access denied.
- Google's separate Location Accuracy prompt was declined. No Google accuracy
  setting or new data-sharing option was enabled.
- The profile screen settled with the city attribution visible, but without a
  visible city, progress indicator or manual fallback.
  [Settled screenshot](07-location-settled.png).

The final observation is consistent with the already documented Android 121
location-confirmation defect. The displayed city and manual correction are
therefore **not accepted** by this run. No inference is made about the actual
coordinate freshness, accuracy, GPS source or geocoding result. Earlier emulator
location history was not cleared or inspected through private app storage.
The previously prepared Android 122 correction still needs its native aftertest.
There was no new product-code change or build in this run.

## Cleanup and preservation

[Data restoration](data-restored.json) and [device restoration](device-restored.json)
confirm the original member row, all 119 table fingerprints, recorded schema and
security state, network modes, timezone and location setting were restored or
unchanged. Both app location grants are denied again. Android retains the selected
granularity flag on a different permission, so the permission flags are honestly
recorded as not byte-identical; this does not leave a location grant enabled.

The newly created setup draft was reviewed and deleted only through normal app
controls. [No-draft confirmation](14-no-draft-after.png) was visually reviewed.
UIAutomator failed to reach idle state after returning to feed. A separate fresh
[screen capture](15-screen-after-ui-timeout.png) confirmed the feed; stale UI data
was not accepted, and no further app restart/retry was needed.

[Final read-only verification](completion.json) confirms:

- All 119 table fingerprints still match the pending natural-day fixture.
- Android 121 remains installed, with its exact APK and 517 old build sources.
- All 517 active sources and all 517 Android 122 candidate inventory entries
  match their recorded hashes; the signed 122 APK is unchanged and uninstalled.
- No production, email, purchase, account/security change or profile save.

One initial read-only comparison incorrectly compared the candidate's versioned
`app.json` against the workspace hash. The final comparison uses the pre-existing
candidate inventory, not a newly accepted hash. No source was changed to pass.

The natural-day aftercheck is still no earlier than **7 November 2026,
04:29:44 Europe/Oslo**. After its observation and exact cleanup, Android 122 can
receive the already planned combined city/country, correction and EN/Sorani
alert aftertest. M1 remains open; this run does not accept physical or iOS tests,
map rendering, approximate-coordinate accuracy or the complete location flow.

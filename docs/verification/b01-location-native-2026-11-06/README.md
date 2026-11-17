# B01: Android location permission fallback

Date: 2026-11-06. Status: **PASS_SCOPED**, not full location acceptance.
Installed Android API 36 candidate 121, existing ordinary staging member A.
No new build, app source change, account, login injection, production change,
email, purchase, or Google Location Accuracy activation.

## Observed native flow

1. The app's normal draft review reported no saved profile setup draft.
2. Only member A's staging coordinates were temporarily set to null. City,
   country, identity, and other member records were not changed.
3. Opening onboarding requested Android location permission. Selecting
   **Don't allow** returned an enabled automatic retry and manual city field.
4. Automatic retry reopened the Android permission dialog. **While using the
   app** granted fine and coarse permissions through the normal system UI.
5. Google Play Services offered its separate Location Accuracy service.
   **No thanks** returned the app to its fallback, without a stuck spinner.
   Retry and manual city lookup remained enabled. No profile was saved.
6. All 119 table digests and security controls were restored. Fine and coarse
   location grants were revoked again; no local draft existed afterwards.
   The authenticated feed was visually confirmed on return.

## Evidence and limits

- [Assertions](final-checks.json), [observations](observation.json),
  [database restoration](data-restored.json), [device restoration](device-restored.json).
- [Denied-permission fallback](04-location-fallback.png),
  [separate Google prompt](06-location-allowed.png),
  [fallback after Google refusal](07-accuracy-declined.png),
  [no leftover draft](09-draft-after-test.png), [restored feed](10-restored-feed.png).
- The APK and 517 workspace plus 517 candidate source hashes were unchanged.
  The pending natural-day story and its fixture rows were unchanged.
- Android retains flag `524288` on the denied fine-location permission: selected
  granularity, not a grant. Both permissions are denied; user-set/user-fixed
  flags were cleared. This metadata is **not byte-identical** to the baseline.
  No global reset, reinstall, private storage edit, or data wipe was used.
  Definition: [Android PackageManager source](https://android.googlesource.com/platform/frameworks/base/+/android17-release/core/java/android/content/pm/PackageManager.java).
- The first cleanup transaction rejected a write to the generated geography
  column and rolled back. Cleanup was corrected to restore only writable
  columns; all digests then matched. This was a test-helper error, not an app defect.
- Still unaccepted: successful GPS position, reverse geocoding, approximate
  permission, map rendering, Sorani for this specific flow, iOS, and physical GPS.
  Existing manual-city evidence is preserved, not repeated or enlarged here.

Procedure used: `tmp/b01-location-native-20261106.cjs`. It is evidence tooling,
not another plan or an instruction to repeat completed tests.

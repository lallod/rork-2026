# B01: Android 122 location presentation aftertest

Scoped evidence for the existing B01 remainder, not a new plan or full-device acceptance.

## Candidate and installation

The already signed Android 122 package was installed in place over 121 only
after the natural-day story test had completed and its exact fixture was
removed. No new build, cloud upload, application publication or data wipe.
Package identity, UID, data inode and first-install time were preserved.
The ordinary staging member remained signed in and the feed loaded.

[Installation](install.json), [baseline](baseline.json),
[installed feed](01-installed-feed.png), [postflight](postflight.json).
APK SHA-256: `e25ab43bbb2e1a60adfacfdf1e8186330570e18b837e5ffb986f49502ffcaf52`.

## Delivered portions

- Existing resolved city/country is visible as **Berlin, Germany** in the
  new confirmation row, with a 126 x 126 pixel edit target in the UI capture
  (the component sets a 48 dp minimum). [Actual screen](05-city-confirmation.png).
- Editing opens the prefilled manual field and explicit automatic-location
  retry button. No location permission prompt was opened or grant added.
  [Manual controls](07-manual-location-visible.png).
- The verified exact input **Oslo, Norway** remained present when the app
  reported its city service unavailable. Continuing without a valid city was
  disabled. This verifies failure handling, not successful Oslo resolution.
  [Exact input](10b-exact-city-entered.png),
  [visible unavailable result](12-location-result-status.png).
- No profile was submitted. There was no existing setup draft before the
  test; only the newly created draft was removed through the ordinary review
  and confirmation controls. [Before](03-no-draft-before.json),
  [review](13-cleanup-review.json), [after](14-no-draft-after.json).

## Limits and observations

The first automated fill produced `lo, Norway`, not the intended city. Its
lookup displayed Driva, Norway and is explicitly excluded from Oslo acceptance.
A second attempt retained a leading `y`; it was rejected by the exact-input
assertion before another lookup. Clearing with ordinary repeated backspace
then entering the full text produced the verified exact query. These input
attempts are preserved; their cause is not established as an application bug.

The exact Oslo lookup showed the app's explicit temporary-service-unavailable
message. The upstream cause/status was not captured, so this report does not
claim a provider outage, quota exhaustion or an authorization failure. No
gateway, rate limit, origin rule, authentication setting or provider was changed.
The unavailable message is shown at the form footer, outside the city field's
viewport; this run does not grant complete feedback-placement acceptance.

Successful manual resolution on this candidate, current GPS/approximate
resolution, Sorani presentation and the installed Sorani story-dialog OK
aftertest remain open. Older completed permission-choice and other native
tests are not reopened. No screen-reader, second-device, physical iOS/Android
or full B01/M1 acceptance is claimed.

The [completion receipt](completion.json) records the reviewed images and exact
postflight scope. All 119 monitored tables, checked security state, location
permissions, device settings, network modes and timezone are unchanged from
this test's starting state. The final state is the authenticated English feed.

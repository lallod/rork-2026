# B01: Android 122 location resolution and local feedback correction

Date: 2026-11-07. This is evidence for the existing B01 task, not a new plan.

## Native result

- The installed APK remained Android 122. No new build, deployment, OTA,
  production change, administrator change, purchase or email was performed.
- The exact manual input `Oslo, Norway` was verified before one explicit lookup.
  The lookup again showed the city-service-unavailable message. Continue stayed
  disabled. The underlying HTTP/provider cause was not captured and is not
  inferred from the generic message.
- That message appeared at the end of the long profile form, far from its city
  input. This reproduced the feedback-placement defect within B01.
- A temporary Android GPS test provider supplied the neutral emulator position
  37.421998,-122.084000. The app resolved it to `Mountain View, United States`
  and visibly displayed that city/country before any profile submission.
  This proves the emulator location-to-city presentation path, not physical GPS.
- The resolved field, translated edit label, manual input and both retry controls
  were inspected in Sorani after a clean app restart. Text fitted without overlap.
  The geographic proper name remained unchanged. Font scale was 1.0.

Screenshots: [exact manual input](exact-oslo-input.png),
[manual failure at footer](manual-footer-visible.png),
[English resolved city](location-section-visible.png),
[Sorani resolved city](ckb-cold-location-region.png),
[Sorani editor](ckb-manual-editor.png).

## Local correction

`app/onboarding-profile.tsx` now keeps location feedback separate from form-save
feedback and renders it inside the location editor with an accessible live alert.
Editing, retrying and successful resolution clear the old location message.
Existing permission, account/request, save and busy guards remain in place.
Existing translated strings are reused; no provider behavior was changed.

Checks: 19 location UI/callback tests, 61 location boundary tests, 45 draft safety
tests, TypeScript and focused ESLint all passed. See [local checks](local-checks.json)
and [completion](completion.json) for exact source hashes and scope.
The correction is local source only and is NOT installed in Android 122.
Its native visual aftertest remains open.

## Cleanup and limitations

- There was no setup draft before this test. Only the new 11:51 test draft was
  removed through the app's own confirmation; the app then reported no draft.
- All 119 table fingerprints and server security state matched the established
  baseline. No profile or language preference was submitted to the server.
- The test provider was removed and shell mock access returned to default.
  Both app location grants are denied again. Android retained flag 524288 on the
  last precise choice instead of the prior coarse choice; permission flags are
  therefore not byte-identical. No global reset or app-data wipe was used.
- Font, rotation, timezone and network modes were restored/unchanged. The final
  [English feed](cleanup-feed-final.png) shows the original logged-in test member.
- Warm navigation initially retained an older settings page: the attempted
  welcome language change was superseded, and a draft-write warning appeared.
  Those intermediate screens are not accepted as the Sorani result. A clean
  restart produced the accepted Sorani captures. This is not a broad acceptance
  claim for warm navigation or draft recovery.
- Fresh UI inspection sometimes failed to reach idle. No cached XML was used as
  fresh evidence. The final feed was checked from a direct fresh screenshot.

Next active work remains in PLAN.md: diagnose the exact manual-city failure,
verify a successful manual lookup, aftertest this local feedback correction in
the next candidate, then continue the unchanged named B01 remainder. The completed
story-dialog and natural-day story tests are not reopened. M1 remains open.

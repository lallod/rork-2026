# B01: unsubmitted story and rejected proxy fault injection

Date: 2026-11-06. Existing ordinary staging member, Android 121/API 36.
This is evidence under B01, not a separate plan.

## Accepted observation

An artificial camera photo was selected but never submitted. After an actual
app process stop and cold composer open, there was no photo, recovery marker,
story or uploaded object. Publish was disabled. All 119 table fingerprints
and schema/security controls were unchanged. See `unsubmitted.json` and
`02-unsubmitted-cold-composer.png`.

This proves safe discard and no automatic publication, not persistent recovery
of an unsubmitted image. App data and authentication were not cleared.

## Rejected fault injection

The next trial denied new proxy connections but did not interrupt an existing
connection. A neutral story, media row and storage object were actually saved.
The app reached the story viewer and subsequently recorded synthetic views.
The expected publication-error assertion failed. `04a-blocked-current.png`
shows the actual viewer, not the requested failure state.

This trial is NOT accepted as a before-upload network interruption test. No
TLS interception or credential extraction was used. The replacement trial is
in `../b01-story-before-upload-offline-2026-11-06/`, using verified airplane
mode with Wi-Fi and mobile data off.

## Cleanup

The app was stopped; only the exact new test story, asset, storage object and
new view rows were removed. Existing rows were compared before deletion.
`cleanup.json` confirms all 119 tables and schema/security controls restored.
`relay-final.json` and `device-restored.json` confirm the proxy, reverse mapping,
camera permission and other device settings restored. No production changes,
outbound email, purchases, account changes or new app build were made.

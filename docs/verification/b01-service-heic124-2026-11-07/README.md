# B01 / S15: Native HEIC service draft

Date: 2026-11-07. Existing ordinary staging member, Android API 36,
unchanged signed build 124. This evidence closes only the previously named
service HEIC selection/crop/draft surface, not the full service or B01 task.

## Verified

- Orientation-6 HEIC opens upright and remains upright after square logo crop.
- Cancelling a replacement photo picker preserves the selected logo.
- The 12-megapixel tiled HEIC decodes, crops to 16:9 and returns as a cover.
- Both charts can be selected together for the gallery, retaining order and orientation.
- Removing the first gallery item retains the second and renumbers it.
- Cancelling draft discard retains the logo, cover and remaining gallery image.
- Confirming discard reopens an empty name and image step, with no recovery gate.

The final authenticated feed is visible in `34-final-feed.png`. Exact UI
assertions, reviewed images and hashes are recorded in `completion.json`.

## Preservation

`postflight.json` compares all 119 staging table fingerprints and schema/security
controls with `baseline.json`. They are unchanged. No service was submitted and
no media uploaded. Account, app identity, settings, network and timezone are
preserved. All three temporary public-gallery test files were removed by their
recorded media IDs after path and SHA-256 checks. No other gallery file was removed.

Two neutral CC0 charts from the previously verified HEIC fixtures were selected.
The EXIF/GPS chart was prepared but not selected and is not claimed as tested here.
The existing fixture provenance is preserved in
`../b01-report-heic-2026-10-31/fixtures/provenance.json`.

## Observation And Limits

The emulator took noticeably longer to decode/crop the 12MP image and prepare
the gallery. Early `13-cover-crop`, `16-cover-returned`, `23-gallery-return` and
`24-gallery-preview` images show loading, not final acceptance. Despite its name,
`14-cover-selected.png` shows the loaded crop editor; the actual returned cover
is in `18-cover-settled-check.png`. The bounded Android crash/ANR event read was
empty. Physical-device speed is not accepted by this test.

No new product code, build, backend deployment, production setting, email,
purchase or publication was needed. Camera capture, actual HEIC service upload,
output metadata sanitization, other HEIF variants, private-file lifetime,
physical Android/iOS and screen-reader acceptance remain outside this result.
Previously completed report HEIC and other service tests remain closed.

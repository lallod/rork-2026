# B01 / S15: native service HEIC upload

Date: 7 November 2026. Result: **PASS, scoped to three gallery fixtures**.
Existing Android build 124, API 36, ordinary staging member A. No app-code
change, rebuild, new login, admin change, production operation or publication.

## Verified

1. Native Android multi-selection returned the neutral 12MP tiled, orientation-6
   and EXIF/GPS/XMP HEIC fixtures. All three decoded in the service draft.
2. One ordinary native submission created exactly one pending provider,
   one service/offering/listing, three gallery rows and three stored images.
   The provider was not approved and the listing remained pending payment.
3. Actual stored files were JPEG: 2048x1536, 1200x800 and 1600x1200 respectively.
   All lacked embedded EXIF, XMP, IPTC and orientation tags. The orientation
   chart remained upright and unmirrored. Pixel comparison and visual review
   matched the three reference charts; the 12MP image respected the size limit.
4. The saved native profile displayed all three images in selection order.
5. Ordinary owner removal returned an empty active service list. Reopening the
   composer showed empty fields/images and no pending-submission recovery gate.
6. The three temporary Android gallery files were removed using exact path,
   MediaStore ID and SHA-256 checks. The existing login, APK, settings, network,
   timezone, source controls and scope lock were preserved.

## Evidence

- [Exact submission receipt](receipt.json) and [stored-file checks](output-check.json).
- [Saved native gallery](19-gallery.png), [owner list](20-owner-list.png),
  [empty active list](24-owner-empty-confirmed.png), [fresh images step](26-empty-images.png).
- [Local-file cleanup](fixture-cleanup.json), [postflight](postflight.json),
  [six-group completion and evidence hashes](completion.json).
- Fixtures and reference previews are reused from the existing
  [CC0 fixture provenance](../b01-report-heic-2026-10-31/fixtures/provenance.json).

## Limits And Cleanup

All pre-existing rows in the eight watched tables and all other 111 tables
remained unchanged, including schema/security controls. The new provider is
soft removed. Its neutral server JPEGs and associated test history remain;
this is not a claim that all 119 tables were restored to their original state.

The synthetic GPS text printed in the chart pixels intentionally remains.
Only embedded metadata is stripped. Exact new file bytes were inspected with
the existing protected staging service credential, not as an access-control test.

A transient confirmation-needed message appeared during saving. No resend was
made; the server receipt and subsequent native profile/list confirmed success.
One postflight assertion initially compared database Date objects with saved JSON
strings; normalizing both to JSON fixed the test harness, not application code.

Camera, other HEIF variants, actual iPhone/Android performance, private app-file
boundaries and previously named B01 remainder are not accepted by this test.
Large HEIC decoding was slow in the emulator. No full-app acceptance is claimed.

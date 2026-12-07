# B01 / S15: HEIF variant behavior, Android 124

Date: 2026-11-07. Existing Android API 36 emulator, unchanged build 124,
ordinary staging member A. Local service draft only, never submitted.

**Result: scoped behavior passed; 10-bit format support remains open.**
This does not close B01 or M1, and does not reopen the earlier successful
8-bit HEIC upload or local crop/discard evidence.

## Observed outcomes

| Case | Observed result | Evidence |
| --- | --- | --- |
| Four-image HEIC | Native gallery selects image 3, explicitly marked PRIMARY IMAGE, rather than image 1. | [Preview](05-multi-returned.png) |
| Truncated HEIC | Visible "Could not choose image" alert; prior primary image is retained and gallery picker becomes available again. | [Alert](10-damaged-alert.json), [retained image and enabled picker](11-damaged-preserved.json) |
| Display P3, 10-bit HEVC RExt | Rejected with the same visible alert. Existing image remains after acknowledgement. This is controlled rejection, **not successful decoding or colour support**. | [Alert](17-p3-settled.json), [preserved preview](19-after-p3-error.png) |
| Valid reselection | After both errors, removing and reselecting the valid multi-image fixture again displays the correct primary image. Name, location and bio are unchanged. | [Reselected image](25-valid-reselection.png), [preserved fields](26-preserved-basics.json) |
| Discard and cleanup | Normal discard returns to feed. A new draft has zero text counters and no image previews. Only the three exact test files are removed from shared emulator storage. | [Discard dialog](27-discard-dialog.json), [empty fields](29-new-empty-basics.json), [empty images](30-new-empty-images.json), [file cleanup](fixture-cleanup.json) |

## Fixture provenance

The three neutral samples come from the publisher's
[HEIC sample collection](https://heic.fyi/heic-sample-files), identified there
as CC0-1.0. Files were checked against its published SHA-256 values before
installation. [Saved manifest properties and checksums](provenance.json).
Codec, bit-depth and colour-profile descriptions are source-provided
properties, not independent colour-science measurements by this test.

- `multi-image-burst.heic`: four top-level images, primary item 3, 8-bit.
- `broken-truncated.heic`: intentionally incomplete image data.
- `display-p3-10bit.heic`: one 1600 x 1200, 10-bit, HEVC RExt image with a
  Display P3 ICC profile. Android's picker also displayed a black thumbnail.
  The failing component/root cause has not been isolated. This result must
  not be generalized to every 10-bit HEIC file or to physical phones.

These fixture files contain no member content. Local copies under `fixtures/`
are retained as reproducible test evidence; the three emulator copies are gone.

## Closure boundaries

[Postflight](postflight.json) matches all 119 table fingerprints and the
schema/security state to the baseline. The APK hash, 517 checked sources,
installed identity, permissions, network, timezone, display settings and
locked scope are unchanged. The same ordinary native member session remains
on the feed. No app code, new build, upload, provider row, production setting,
admin setting, email, purchase or publication was introduced by this test.

[Completion record](completion.json) separates five behavioral checks from
the unresolved P3-format acceptance. Fresh UI dumps occasionally failed or
captured the intermediate "Opening..." state. Such captures are retained,
but are not counted as settled results or performance evidence. In particular,
`09-damaged-result.json` and `16-p3-result.png` are intermediate observations.
Only the settled evidence linked above establishes the final outcomes.

Still unproved here: actual acceptance of this 10-bit RExt variant, other
HEIF variants, camera, HDR/colour accuracy, physical-device performance,
iOS, private cache/file boundaries and server upload/bytes for these three
fixtures. Functional discard is not proof of private cache erasure.
Do not repeat the same P3 attempt on the unchanged emulator without a new
technical basis. These remain within the existing B01 criteria, not a new plan.

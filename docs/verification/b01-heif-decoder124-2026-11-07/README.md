# B01 / S15 / T08: isolated HEIF decoder diagnosis

Date: 2026-11-07. Android API 36 x86_64 emulator, existing KurdLove build 124.

**Result: the exact 10-bit P3/RExt rejection is reproduced in Android's own
image APIs without KurdLove or Expo. No app-specific decoding fix is established.**
This is not successful 10-bit format acceptance or completion of B01/M1.

## Why this was a new bounded check

The [preceding native test](../b01-heif-variants124-2026-11-07/README.md)
proved controlled rejection and preserved drafts, but could not determine
whether the valid 10-bit fixture failed inside KurdLove. Instead of repeating
the picker test or rebuilding the app, this check calls `ImageDecoder` and
`BitmapFactory` directly in one separate shell-owned Android process.

The [probe source](HeifDecoderProbe.java) reads only three allowlisted neutral
fixtures under `/data/local/tmp/b01-heif-decoder124-20261107/`. It has no
network, application-context, database, preference, account or app-storage code.
It recycles each decoded bitmap. The source is compiled using the existing
local JDK/Android SDK; only a DEX archive and the three test files are copied
to that dedicated emulator directory. Nothing is installed as an application.

## Actual results

| Fixture | ImageDecoder, software allocation | BitmapFactory |
| --- | --- | --- |
| `multi-image-burst.heic` | Decoded, 1280 x 960, ARGB_8888/sRGB | Decoded, same dimensions/configuration |
| `broken-truncated.heic` | DecodeException: invalid input | Null bitmap |
| `display-p3-10bit.heic` | IOException: `getPixels failed with error invalid input` | Null bitmap |

[Raw structured results, OS fingerprint, execution UID and advertised codec
profiles](platform-result.json). The positive control succeeds through both
APIs, while the P3 fixture fails through both. This establishes a platform-level
failure for that file, independent of the app. It does not isolate the exact
codec implementation defect or prove that all 10-bit files are unsupported.
Elapsed times are diagnostic observations, not device performance acceptance.

Fixture descriptions and published checksums are preserved in the
[previous provenance record](../b01-heif-variants124-2026-11-07/provenance.json),
from the neutral [CC0 sample collection](https://heic.fyi/heic-sample-files).
Checksums were checked locally and again on the emulator before execution.

## Disposition and preservation

T08 already requires correct handling of supported formats and safe rejection
of unknown ones. The prior native test satisfies the scoped rejection behavior
for this file. It is not a requirement to introduce a new universal HEIF codec.
Do not repeat this exact attempt on the unchanged emulator without new evidence.
Camera physics, real-phone image compatibility, HDR/colour accuracy and iOS
remain in the existing physical/native criteria; none are declared passed here.

[Cleanup](cleanup.json) confirms removal of only the four checksum-verified
probe files and their now-empty directory. No MediaStore entry was created.
App identity, APK, 517 checked source files, display/network/timezone settings
and locked scope are unchanged. No private app files, auth/session data or
database were read. Consequently this packet does not claim a new 119-table
database comparison; that comparison belongs to the preceding native test.
No app code, build, permissions, production, admin, email, purchase or
publication changed. Existing native sign-in was not touched.

[Machine-readable closure](completion.json). Historical native evidence remains
immutable; this result supersedes only its uncertainty about whether the exact
P3 failure can be reproduced below the app, not its unpassed format acceptance.

# B01 / S06: native swipe gestures and offline rewind

Date: 6 November 2026. Staging only, Android API 36 emulator, installed
version 121, English. This is scoped evidence within PLAN.md, not a new plan.
It supplements the separate button-action evidence without repeating its scope.

## Observed successful paths

- A short drag returned the same AI card without saving an action.
- Left swipe saved exactly one Pass and moved from Viyan to Lavin.
- Right swipe saved exactly one Like from each of the two photo zones.
- Upward swipe saved exactly one Super Like.
- Rewind removed each saved action and restored Viyan; Rewind then disabled.
- Rewind without network showed a failure, kept Lavin and retained the exact
  saved Like. Reconnection did not undo automatically. One deliberate online
  retry removed the action and restored Viyan.

The target was always the disclosed AI test profile Viyan, not a real member.
Screenshots were reviewed directly. Each result was checked against staging
records; no real match, message or notification was created.

## Interruption and limits

During the first right-swipe command, Windows recorded a host emulator crash:
`qemu-system-x86_64.exe`, exception `0xc0000005`, unknown module. No action was
saved. This does not establish an app crash or its cause. One bounded restart
used the same emulator arguments, without wipe, reinstall, snapshot restore or
session injection. The existing login, APK and tested settings were preserved.

The first right-swipe attempt after that restart returned successfully from ADB
but did not produce a saved action or success notice. The cause remains
unresolved. Subsequent right swipes from both photo zones succeeded, including
the same coordinates as the unsuccessful attempt. A proposed photo-zone-specific
problem was therefore not reproduced; no speculative app fix was made.

The accepted result is the demonstrated successful gesture and recovery paths,
not uninterrupted runtime stability or reliable response to every first gesture.
These observations remain under B01/S06 and do not reopen previously accepted
button-only tests. No full S06, real-member matching, recipient-native, Sorani,
screen-reader, iOS or physical-mobile acceptance is claimed.

## Restoration and provenance

All 119 monitored table digests match this test's baseline. The temporary city,
distance and intent filters were restored exactly. No synthetic test action
remains. Schema, security state and network modes were restored or unchanged.
The already pending natural-day story was part of the baseline and is preserved.

All 517 workspace source hashes, all 517 preserved build-source hashes and the
installed APK hash are unchanged. No application/backend code or deployment was
changed. The final fresh screenshot shows the logged-in feed after cleanup;
it is a restoration check, not a full feed-design approval.

- `visual-review.json`: direct visual observations and explicit limits.
- `completion.json`: assertions, scope, open observations and evidence hashes.
- `runtime-resume.json`: host event and one bounded recovery receipt.
- `cleanup.json` and `postflight.json`: exact restoration and unchanged candidate.

B01/M1 remains open. The separate natural-day check cannot be completed before
7 November 2026 at 03:29:44 UTC (04:29:44 Norway time).

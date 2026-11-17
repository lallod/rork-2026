# B01: process death during partial story transfer

Date: 2026-11-06. Android 121/API 36, existing ordinary staging member.
Result: **PASS_SCOPED_NATIVE**. This packet records evidence under the existing
B01 task; it is not a new plan or general mobile acceptance.

## Method and result

The app was cold-started after installing a temporary loopback-only CONNECT
relay, restricted to the staging Supabase authority. Actual bidirectional app
traffic through that relay was confirmed before arming the cutoff. No TLS
termination, credentials, headers or image payloads were inspected or logged.

An artificial camera image was selected and Publish pressed once. After
24,576 encrypted bytes had been forwarded since arming, the relay stopped
forwarding and force-stopped the app. A further 9,933 buffered bytes were not
forwarded; the largest encrypted chunk was 25,273 bytes. This establishes a
partial transfer during that native submission, not a failure before sending
or a discarded acknowledgement after a completed upload. These are encrypted
transport counts, not an exact count of JPEG-body bytes.

No committed storage object, media row or story existed after the cutoff.
All 119 table fingerprints and schema/security controls matched the baseline.
The proxy and reverse mapping were then removed before cold recovery.

Cold recovery showed the unfinished attempt without automatically publishing.
Explicit Continue displayed the missing-photo explanation. Canceling removal
kept the attempt; confirmed removal persisted after a further process restart.
A replacement camera image could be selected and was removed without sending.

## Evidence and cleanup

- `baseline.json`, `relay-start.json`, `relay-arm.json`, `submit.json` identify
  the installed candidate, confirmed transport and explicit native submission.
- `relay-cut.json`, `process-stop.json`, `cut-verified.json` record the actual
  partial transfer, process stop and unchanged server state.
- `06-missing-photo-recovery.png`, `07-missing-photo-message.png`,
  `08-remove-confirmation.png`, `09-recovery-removed-after-restart.png` and
  `10-replacement-photo.png` capture the resulting native UI.
- `missing-photo.json`, `discard.json`, `cleanup.json`, `relay-final.json`,
  `device-restored.json` and `completion.json` record the assertions and final
  restoration of camera permission, proxy, reverse mapping and device settings.
- `11-final-current.png` confirms the settled, authenticated feed after cleanup.
  The earlier `07-restored-feed.png` captured loading and is not feed acceptance.

Same APK and all 517 product-source hashes were verified at closeout. All 119
tables remained unchanged; no backend cleanup writes were needed. The existing
member session was retained. No new build, product/backend change, production
action, publication, email, purchase, account or MFA change was made.

## Limits

This proves an understandable missing-photo path after partial transfer and
process death, not durable recovery of a local image. Full natural 24-hour
story lifetime, real second-native-recipient/reply flows, other account-switch
boundaries, native admin moderation, screen reader, iOS and physical-device
acceptance remain outside this result. B01/M1 remain open.

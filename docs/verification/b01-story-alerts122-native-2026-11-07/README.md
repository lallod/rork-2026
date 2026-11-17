# Android 122 story result dialogs

Date: 7 November 2026. Existing task B01, screen S05. This is verification evidence, not another plan.

The live story deletion failure and success dialogs pass in English and Sorani on the already installed Android 122. All four result dialogs have the selected language's acknowledgement label. Sorani was checked at font scale 1.3; titles, body text and buttons remained visible without observed clipping or overlap.

## Verified results

| Language and text scale | Failure while offline | Explicit retry after reconnect |
| --- | --- | --- |
| English, 1.0 | Correct title, body and OK; exact story retained | Correct success dialog and OK; exact story soft-deleted |
| Sorani, 1.3 | Correct translated title, body and acknowledgement; exact story retained | Correct translated success dialog and acknowledgement; exact story soft-deleted |

Reconnecting alone did not delete either story. Each successful deletion followed another explicit confirmation through the native app. The confirmation screenshots retain the neutral fixture caption, linking the action to the intended own story.

Two neutral, text-only own stories were prepared under the existing ordinary staging member's role. This preparation is not evidence of native story publication. No media objects were created.

## Evidence

- [English failure](en-failure.png) and [checked result](en-failure-checked.json).
- [English success](en-success.png) and [checked result](en-success-checked.json).
- [Sorani failure](ckb-failure.png) and [checked result](ckb-failure-checked.json).
- [Sorani success](ckb-success.png) and [checked result](ckb-success-checked.json).
- [Visual review](visual-review.json), [cleanup](cleanup.json), [postflight](postflight.json), [restored feed](restored-feed.png) and [completion](completion.json).

## Preservation and limits

Both fixture rows and ten new synthetic test-view rows were removed with exact ownership, identity and full-row guards. All 119 table fingerprints match the pre-test baseline. Schema, security controls, app permissions, timezone, network modes and display settings are restored or unchanged. The existing login remains present. The installed APK and all 517 workspace and 517 candidate source files match the Android 122 evidence.

Early repeated deep links and UI-idle reads did not reliably capture the intended story before automatic playback advanced. Those captures were excluded. Accepted actions opened the visible own-story entry from the feed; fresh images and native dialog trees established the actual result. Loading frames were not accepted.

The two defensive non-owner/local-preview alert branches were not forced by changing security or app mode. Existing local tests remain their evidence. This result does not close the city/GPS flow, Sorani location checks, other B01 remainders, M1, iOS or physical-device acceptance.

No product or backend code, security settings, admin, MFA or production changed. No new build, publication, email or purchase was made.

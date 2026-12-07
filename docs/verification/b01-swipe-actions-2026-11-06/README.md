# B01 / S06: native synthetic-profile actions

Status: scoped pass on 6 November 2026. This is evidence, not a new plan.

## Candidate and scope

- Installed Android version 121, Android API 36 emulator, English, 1080 x 2400.
- APK SHA-256: `e4b82f5ccc42fe3b6b88bb9c92787cb7c56aa7aefa16060cd2fff13dab880d4f`.
- Existing ordinary adult staging member A; one visibly disclosed AI profile, Viyan.
- Native buttons only: Pass, Like, Super Like, Rewind. No real recipient or matching test.
- Own test location/distance/intent filters were temporarily prepared, then exactly restored.
- Initial empty cards reflected the existing friendship filter, not a reproduced app defect.

## Results

| Check | Observed result | Evidence |
| --- | --- | --- |
| Pass without network | Visible save failure; Viyan retained; zero stored actions | `04-offline-pass.png`, `offline-pass-readback.json` |
| Reconnect | No automatic resubmission; failed loading required explicit Retry | `05-online-ready.json`, `online-before-retry.json` |
| Reload, then explicit Pass retry | Viyan returned, then next card appeared; exactly one Pass stored | `06-loaded-again.png`, `07-pass-retry.png`, `pass-saved.json` |
| Undo Pass | Viyan restored, Rewind disabled, zero stored actions | `08-pass-undone.png`, `pass-undone.json` |
| Like | Exactly one Like stored; visible notice says AI profiles do not create real matches | `09-like-saved.png`, `like-saved.json` |
| Undo Like | Viyan restored; zero stored actions | `10-like-undone.png`, `like-undone.json` |
| Super Like | Exactly one Super Like stored; same explicit no-real-match disclosure | `11-superlike-saved.png`, `superlike-saved.json` |
| Undo Super Like | Viyan restored; zero stored actions | `12-superlike-undone.png`, `superlike-undone.json` |

The first post-reconnect action attempt stopped before any tap because the action
button was absent on the load-error screen. `05-pass-retry-before.png` records that
guarded stop. One load Retry, followed by one deliberate Pass, completed recovery.
This does not establish lost-server-acknowledgement idempotency.

## Restoration

`cleanup.json` and `postflight.json` verify all 119 monitored table digests, schema
and security state against this test's baseline. The temporary preference and
location changes are restored, and the native Rewind operations already removed
all three actions. No extra action remained for database cleanup.

All 517 workspace source files, all 517 preserved candidate source files and the
installed APK are unchanged. Android settings and network modes are restored;
the default-network instance number changed normally after reconnect.

The pending natural-day story from the separate 6 November test is included in
this baseline and remains untouched. Its expiry check is not due before
7 November 2026 at 04:29:44 Europe/Oslo. No clock or expiry timestamp was changed.

The restored logged-in feed was visually checked in `99-restored-feed.png`.
Two accessibility-tree captures failed with "could not get idle state" after
cleanup. A fresh direct Android screenshot succeeded; no cached tree was used
and cleanup was not repeated. This is a capture limitation, not a failed cleanup.

No app/backend code, permissions, admin account, MFA, production setting,
deployment, email, purchase or publication changed during this test.

## Acceptance boundary

This completes only the described synthetic-profile button sequence and the
observed offline Pass recovery. It does not accept real-member matching, native
recipient UI, swipe gestures, offline Rewind, Sorani, screen readers, iOS,
physical mobile tests, full S06, the natural-day expiry, or all of B01/M1.

City-priority ordering was already delivered in Android 109:
`../b01-native-closeout-2026-11-04/completion.json`, `passed.swipeCityPriority`.
That older result is preserved, not rerun or claimed as a new test here.

The machine-readable result and artifact hashes are in `completion.json`.


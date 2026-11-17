# B01: story process death before upload

Date: 2026-11-06. Android 121/API 36, existing ordinary staging member.
Result: **PASS_SCOPED_NATIVE**. This is evidence, not a separate plan.

## Observed sequence

1. Selected the emulator's artificial camera image in the story composer.
2. Disabled Wi-Fi and mobile data and enabled airplane mode. Android reported
   no active default network before Publish was pressed.
3. Publication failed visibly. Choosing Not now preserved the selected image
   and the unfinished-attempt controls. All 119 table fingerprints and security
   controls matched the baseline: no story, media row or object was uploaded.
4. Stopped the actual app process, then restored connectivity. Cold opening of
   the composer showed the unfinished attempt, without a selected photo.
   There was no automatic publication.
5. Explicit Continue displayed "Story photo needs to be chosen again" and the
   instruction to remove the local attempt before choosing another photo.
   The attempt was not silently removed, and the database remained unchanged.
6. Canceling removal retained the attempt. Confirming removal cleared it, and
   another actual process restart confirmed it stayed cleared.
7. A new artificial camera image could be selected. It was removed without
   publication. Camera permission, network, device settings, timezone and
   reverse mappings were restored; the existing member session was retained.

## Evidence

- `baseline.json`: APK identity, 517 source hashes, 119 table fingerprints and
  original settings.
- `network-offline.json`, `network-restored.json`: actual network state.
- `04-blocked-publication-error.png`, `05-blocked-photo-retained.png`:
  visible failed publication and retained attempt.
- `06-missing-photo-recovery.png`, `07-missing-photo-message.png`:
  cold recovery and honest missing-image result.
- `08-remove-confirmation.png`, `09-recovery-removed-after-restart.png`,
  `10-replacement-photo.png`: confirmed removal and usable replacement flow.
- `blocked-publish.json`, `missing-photo.json`, `discard.json`, `cleanup.json`,
  `device-restored.json`, `completion.json`: assertions and final fingerprints.

The earlier unsubmitted-image trial is recorded in
`../b01-story-before-upload-2026-11-06/`: safe discard without publication,
not durable local image recovery. Its separate proxy fault injection did not
cut an existing connection and is explicitly rejected. Exact test data from
that rejected trial were removed and all 119 tables restored before this run.

## Limits

This accepts a safe, understandable missing-photo path, not durable recovery
of a local image after process death. A partially transferred image interrupted
mid-upload, the full natural 24-hour lifetime, real second-native-recipient
flows, other account-switch boundaries, native admin moderation, screen reader,
iOS and physical-device acceptance are not proved here. B01/M1 remain open.

No product code, backend configuration, account, MFA, production, publication,
email or purchase was changed. No new app build or broad rescan was needed.

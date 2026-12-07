# B01: real event recipient and withdrawn-link regression

Date: 2026-11-07. Screens: S10, S14, S22. Scoped native result: PASS.
This evidence does not close all of B01 or M1.

## Reproduced Defect

Android 123 received one ordinary, non-synthetic approved test event in
the correct existing two-member conversation. The recipient opened the
correct details. After the controlled test event was withdrawn, chat
removed its title and open action but retained the message text.

A direct app link still displayed the cached event, including active
buttons. Two separate settled reads confirmed this was not just a loading
frame. See the [before image](../b01-real-event-recipient123-2026-11-07/06-withdrawn-direct-settled.png)
and [withdrawal receipt](../b01-real-event-recipient123-2026-11-07/withdrawn.json).

The detail screen used React Query data even after a failed refetch.
Query errors retain the earlier data. Four new source-derived tests
reproduced the fault before the correction; the existing 55 tests passed.

## Correction And Verification

- Only `app/event-detail.tsx` changed in the product, relative to Android 123.
- Live details refetch on mount, including a still-fresh cached entry.
- Event data is shown only after a successful, completed read for this mount.
- Failed or paused revalidation cannot authorize cached event actions.
- PostgREST missing-row objects and unavailable-event errors use the existing
  translated not-found state. No new interface strings were introduced.
- 64 UI regression tests, 153 public-read tests and 90 owner-read tests pass.
  TypeScript and focused lint pass. See [local checks](../b01-real-event-recipient123-2026-11-07/local-checks-r2.json).

Android 124 was built locally for x86_64 and arm64-v8a, audited and signed
with the existing certificate. All 517 controlled sources were checked;
412 product sources were matched in the bundle. The update preserved the
app UID, data inode, initial-install time, permissions and existing login.
See [build identity](../b01-event-access124-2026-11-07/signing.json).

The repeated native test proves:

1. Exactly one message reached existing member A from member B's ordinary
   authenticated staging role. B was not logged into a second native client.
2. The native recipient displayed the correct sender, event and message;
   its composer remained empty. [Chat](03-returned-chat.png).
3. The shared link opened the correct approved event, organizer and city.
   [Approved details](02-native-event.png).
4. Withdrawal removed the event action/title from chat. A direct link to
   the previously cached event now showed `Event not found`, with no event
   action buttons or old details. [Corrected result](05-withdrawn-direct-link.png).
5. The exact recipient read receipt was recorded, without duplicate messages.
   [Assertions](verified.json).

## Cleanup And Limits

Each run removed its one event, one message, three in-app notifications and
one read receipt. The existing ended match and original data were restored.
All 119 table fingerprints and schema/security controls match the baseline.
[Cleanup](cleanup.json), [postflight](postflight.json).

The final loaded English feed was inspected directly. Early loading frames
were not accepted. Final UI-tree reads failed to obtain idle state, so a
fresh Android screencap was used without another restart or logout.
[Final feed](08-restored-feed-loaded.png), [visual review](visual-review.json).

The first local-check launcher could not spawn processes in the sandbox;
the supported-process rerun is the accepted result. An initial signing call
omitted the build-attempt number and stopped before reading credentials;
the explicit attempt 01 completed and removed its temporary private file.

No production, admin, MFA, backend code, security rules, external email,
purchase, cloud build, OTA or store publication changed. Controlled approval
and withdrawal of the neutral staging fixture are not admin-moderation tests.
Two native clients, account switching, multiple share recipients, iOS,
physical devices and the previously documented emulator-stability limit
remain outside this acceptance. Do not repeat this passed scope without a
relevant change or reproduced defect. PLAN.md remains the only task queue.

The reusable build directory `tmp/b01-location-alerts122-20261106` now holds
Android 124. The former Android 123 sources and packager map are preserved
in `tmp/b01-event-source123-20261107`; its signed APK is unchanged.

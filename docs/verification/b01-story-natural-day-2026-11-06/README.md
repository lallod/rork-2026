# B01: natural story lifetime, Android 121

Status: **PASS_SCOPED**, completed 7 November 2026 after natural expiry.
This is evidence and a resume procedure for existing B01, not a new plan.

## Completed natural-day check

The original story remained unchanged for its server-defined 86,400-second
lifetime. After actual expiry, Android 121 showed `Story not found` on both
warm opening and force-stopped/cold opening of the same story. The expired
photo thumbnail was absent from the loaded feed. Both ordinary test members'
live-story queries returned zero rows. No clock or expiry timestamp was changed.

- [Final result](completion.json), [expiry observation](expiry-observation.json),
  [visual review](expiry-visual-review.json).
- [Warm unavailable](11-expired-warm.png), [cold unavailable](13-expired-cold.png),
  [loaded cold-return feed](14-feed-cold-settled.png).
- [Exact cleanup](cleanup.json), [restoration check](closeout-restored.json),
  [final visual review](closeout-visual-review.json),
  [loaded restored feed](15-restored-feed-final.png).

Only this test's story, media record, storage object and new test view rows were
removed. All 119 monitored tables match the pre-test baseline; schema, security,
installed APK and checked device settings were unchanged at closeout. The
historical pending receipt below is retained as evidence, not an active task.

The first cold wait timed out. The same guarded procedure resumed only the cold
portion, preserving the warm screenshots. A longer bounded wait succeeded.
Initial cold-feed/cleanup screenshots were transient empty/session/skeleton
states; separately captured, visually reviewed loaded images above are the
accepted feed evidence. All 54 existing closeout guard tests passed directly
under Node after the helper adjustment. The initial isolated test-runner process
was blocked by Windows sandbox `spawn EPERM`, not a test assertion failure.

This does not claim continuous observation for 24 hours, every CDN/storage
cache lifetime, a second native recipient, account switching, physical iOS or
Android acceptance, or completion of B01/M1. The 122 candidate can now be
installed without invalidating this completed 121 observation.

## Historical start evidence

- Existing ordinary staging account A, existing Android 121 installation.
- One neutral emulator-camera image, submitted once through the ordinary
  native story composer. No direct story insertion or timestamp override.
- Server creation: **2026-11-06 03:29:39.093616 UTC**.
- Server expiry: **2026-11-07 03:29:39.093616 UTC**.
- Exact server interval: **86,400 seconds**. Device and server clocks matched;
  neither clock, timezone nor the expiry value was changed.
- Earliest after-expiry check, with five seconds of margin:
  **2026-11-07 03:29:44.093 UTC / 04:29:44.093 Europe/Oslo**.
- The ordinary member's live-story database query found this exact story.
  Native start visibility was separately reviewed in
  [warm capture 3](02-warm-own-story-3.png): Your Story, neutral image,
  owner controls and replies unavailable for the owner's story.
- [Final feed](03-feed-with-pending-story.png) shows the same neutral story
  thumbnail beside the existing create-story entry.

[Baseline](baseline.json), [clock/defaults](clock-before.json),
[single native submit](submit.json), [publication receipt](publication-receipt.json),
[pending fixture inventory](pending.json), [visual review](visual-review.json).

The APK remains `e4b82f5ccc42fe3b6b88bb9c92787cb7c56aa7aefa16060cd2fff13dab880d4f`.
All 517 source hashes still match that candidate. No product code or build changed.

## Intentionally retained test data

The exact IDs, complete added rows and checksums are in `pending.json`.
One story, one media-asset row, one storage object and six synthetic-story view
rows created by native automatic playback are retained. No story-view row,
deletion-queue row, notification or other table change was recorded.
All pre-existing rows in the allowed tables were preserved; 115 of 119 table
fingerprints are unchanged. This is **not** an all-tables-restored result.

Schema, access rules, account/admin controls, flags and outbound controls were
compared with the baseline. Camera permission, network/proxy, reverse rules,
timezone and other recorded device settings were restored or unchanged.
Production, admin, provider MFA, email, payment and publication settings were
not changed. No external alert or scheduled automation was created.

The expiry is a server timestamp. The PC and emulator do not need to run while
the natural time passes. No claim is made about continuous 24-hour observation.

## Resume procedure for this same fixture

1. Do not recreate the story or shorten its lifetime. Read the server time with
   `node tmp/b01-story-natural-day-20261106.cjs due`; it refuses an early check.
2. Run `node tmp/b01-story-natural-closeout-20261106.cjs observe` after the
   deadline. This validates the exact pending fixture, all 119 table fingerprints,
   unchanged Android 121 APK, 517 preserved build sources and all 517 recorded
   workspace sources before operating the device. The exact later onboarding
   correction is recorded separately below, not treated as installed. It checks both
   ordinary members' live-story queries, warm and cold exact-story links and
   the feed after each return. Four fresh images are saved. A retained expired
   database row is not a claim that it remains visible in the app.
3. Actually inspect all four images named in `expiry-observation.json`. Do not
   accept loading/error screens as success. Record `expiry-visual-review.json`
   with `status: PASS_SCOPED`, `taskId: B01`, the exact story ID,
   `unavailableWarmAndCold`, `expiredThumbnailAbsentFromFeed` and
   `noLoadingOrErrorScreenAccepted` all true only if observed, plus `images`
   containing each observed filename and its actual SHA-256. Do not generate
   this review before observing the images.
4. Run `node tmp/b01-story-natural-closeout-20261106.cjs cleanup`. Its server-time
   and visual-evidence gates run before any device or deletion action. The
   inherited exact-fixture remover rechecks owners, IDs, full rows, storage path
   and references; only this test object and exact added rows may be removed.
   It requires the original 119 table fingerprints and security state to match.
   If unrelated changes occurred, stop and reconcile them, never delete other
   data to force the old fingerprints to match. Do not invoke the old unguarded
   remover or relay-specific restore routine directly for this test.
5. Inspect `15-restored-feed.png`, then record `closeout-visual-review.json` with
   `status: PASS_SCOPED`, that `image`, its SHA-256 and
   `authenticatedFeedWithoutTestStory: true` only when actually observed.
   Run `node tmp/b01-story-natural-closeout-20261106.cjs finalize` to recheck the
   candidate, settings and 119 tables and write the scoped completion receipt.
   Other recipient, account-switch, native-admin, screen-reader, iOS and physical
   device criteria are not covered by this test.
6. Update only the current B01 remainder
   in `PLAN.md`, then regenerate the local admin snapshot and run `pnpm plan:check`.

Other tests must account for this retained fixture when taking their baseline.
Do not run an older whole-baseline reset against it or count this pending test
as complete. No process is needed to keep the waiting period alive.

## Test-harness limitations recorded

- The first receipt assertion incorrectly compared mutable data fingerprints
  with a pre-publication baseline. Only the harness was corrected: the three
  duplicated data hashes that legitimately changed are omitted from the security
  comparison, while exact fixture rows and all 119 tables remain checked.
- `02-live-own-story.png` shows loading only and is not accepted as story visibility.
  Warm frame 3 was visually reviewed instead.
- Android could not provide an idle UI text dump for the final feed. A fresh
  raw screenshot was captured and visually reviewed instead; no cached UI dump
  was used and no text-dump success is claimed.

Full-day acceptance, after-expiry observations and cleanup are still pending.

## Later same-day local correction, without changing this candidate

The separately documented [acknowledgement-label correction](../b01-story-alert-localization-2026-11-06/README.md)
changes two workspace files only. The installed Android 121 APK and its preserved
517-file build inventory at `tmp/b01-map-fix-20261025` are still unchanged, and
[postflight](../b01-story-alert-localization-2026-11-06/postflight.json) confirms
this story and all 119 pending-fixture table fingerprints are preserved.
Use that recorded candidate inventory for the after-expiry source check, not an
assumption that all current workspace files still match Android 121. The local
text correction is not installed and is not part of this ongoing lifetime trial.

## Closeout preparation, 6 November

[Read-only preparation](closeout-preparation.json) confirms the pending fixture
still matches all 119 table fingerprints, with 517 workspace and 517 preserved
build sources unchanged since the latest scoped test. The helper is prepared,
not live-after-expiry tested. No Android action or database write occurred.

[Guard checks](closeout-checks.json) record 39 passing isolated tests, including
early time, changed fixture/candidate, missing visual review, wrong story,
missing/duplicate images and changed image hashes. A real-server early call to
`observe` also refused before any device or cleanup operation. No clock was
changed. The test launcher's child-process mode was unavailable (`EPERM`);
the same Node test file ran directly and all 39 tests passed.

The closeout uses network modes rather than Android's transient network-instance
ID and does not require a relay receipt from the unrelated lost-acknowledgement
trial. This is test-tool preparation only, not an app fix or a completed day test.

## Later location correction, candidate still unchanged

The [simulated-position check](../b01-location-gps-2026-11-06/README.md) reproduced
a hidden resolved-city display in Android 121. Its narrow local correction changes
`app/onboarding-profile.tsx` only and has not been installed. All 119 pending table
fingerprints, the APK and all 517 preserved build sources remain unchanged.

The closeout helper checks 516 workspace files against the latest scoped baseline
and the onboarding file against both exact hashes in
[the local correction receipt](../b01-location-gps-2026-11-06/local-fix.json).
Any unlisted change or altered receipt/hash fails. Its new result explicitly
reports the one local change as not installed, rather than claiming all workspace
files are unchanged. No time, data, APK or visual-review gate has been relaxed.
[54 isolated guard checks and actual source comparison](../b01-location-gps-2026-11-06/closeout-source-checks.json)
passed. The older preparation and 39-check receipts above remain historical,
not overwritten. The natural deadline and pending acceptance are unchanged.

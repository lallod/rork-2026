# Package 84: Native media dialogs and interruptions

Date: 2026-09-25. Scope: local client implementation and verification only.
No backend, migration, provider configuration, real-account mutation, publication,
commit or push was performed. This is not physical-device acceptance.

## Implemented

- Shared camera/library handling distinguishes an explicitly open system dialog
  from subsequent work. Permission and picker results wait for an active app before
  conversion/handoff, including Android focus after blur. Owner/account/route checks
  still apply; returning to the foreground cannot revive a departed owner.
- The return wait is bounded to five seconds after the dialog promise resolves.
  It does not time out while the user is choosing a photo. A missing return, owner
  departure or disposal cancels continuation without starting background work.
- Outside the dialog phase, background/inactive or Android blur permanently
  invalidates that operation. Failed/stale conversions release only private outputs.
- Chat keeps the image activity alive through upload and sending. A valid picker
  return can continue, but a later background/return cannot continue the old upload.
- Microphone permission uses the same explicit-dialog handling. Real interruptions
  cancel recording, stop/reset the audio lease, and prevent audio handoff. Native
  recorder error/reset/unexpected-finish callbacks also cancel. The expected stop
  callback during an intentional finish does not cancel a valid recording.
- Already-started message delivery can persist a known image/voice acknowledgement
  while the same account/conversation remains current. Foreground recovery settles
  that receipt without another send. Unknown responses retain the original attempt.
  Newer composer text is not cleared by media delivery.
- Failed local writes remove only their optimistic row even after backgrounding.
  A display-cache failure cannot turn durable media delivery into a send failure.

## Focused Tests

683 actual-source isolated cases passed. Native APIs, storage and network responses
are injected. These exercise application logic, not native OS implementations.

| Script | Passed |
| --- | ---: |
| native-media-lifecycle-check | 75 |
| chat-voice-text-safety-check | 43 |
| chat-image-account-safety-check | 61 |
| profile-image-lifecycle-check | 70 |
| message-send-foreground-check | 46 |
| message-foreground-check | 57 |
| chat-outbox-draft-recovery-check | 36 |
| chat-share-context-recovery-check | 36 |
| local-chat-storage-safety-check | 28 |
| chat-composer-retry-check | 23 |
| local-send-draft-recovery-check | 46 |
| local-send-restart-check | 32 |
| story-reply-recovery-check | 36 |
| local-event-visibility-check | 94 |

The new suite covers delayed dialog return, Android focus ordering, timeout,
owner departure, disposal, late active events after a suspended timer, duplicate dialog attempts, real picker conversion,
recording interruptions/errors and confirmed media recovery in a fresh runtime.
The package/script scanner registers it as a local quality stage.

Existing brittle fixtures were updated for the current guards and real lifecycle
dependency. The last image-handoff check now targets conversion completion instead
of counting permission-phase calls. No product assertion was removed.

## Browser Verification

12 selected runs passed: four scenarios each at English 390x844, English 360x800,
and Sorani 360x800. The scenarios are image dialog return, interruption during
upload, interruption after dispatch with a known acknowledgement, and the existing
text-acknowledgement recovery regression. Other scenarios were explicitly unselected.

The browser uses the actual web file chooser with a repository image, mocked local
API responses and simulated document visibility. Photo display, preserved text,
request counts, durable receipts and horizontal bounds are checked. English and
Sorani dialog screenshots were visually inspected; no layout change was needed.

Evidence: `rork-2026-main/expo/.tmp/native-media-lifecycle/` with subdirectories
`en-390x844`, `en-360x800`, `ckb-360x800`. Each contains `dialog.png`, `upload.png`
and `acknowledgement.png`. The fixture web entry is
`entry-323f515a2692644a4a8d82c2d9c34e72.js` after a clean final-source build and
a successful rerun of all 12 selected cases. The fixture intentionally contains the local mock
API address and must not be published.

## Additional Checks

- TypeScript and lint for all four changed runtime files: PASS.
- Changed script syntax and final whitespace/diff validation: PASS.
- Implementation integrity, 78 Supabase live-surface checks and frontend production
  environment policy: PASS.
- Script integrity: 345 scripts across 10 packages. Scan-runner regression: PASS.
- Sorani inventory: 733 scanned files, 3188 registered user-visible sources,
  zero missing; dynamic coverage 237 tests, active classification review and
  12 font contracts: PASS. This is catalog coverage, not linguistic proofreading.
- Final web/iOS/Android diagnostic exports: PASS. The final timeout guard was
  inspected in each bundle, with no mock API address or test-access marker.
- Output: `tmp/native-media-lifecycle-final`. Final entry bundles:
  - web: `entry-71a7e94cd771ac8a0346a724f08e2a00.js`
  - iOS: `entry-504fc7a339e0005ecd177b639eac0685.js`
  - Android: `entry-92bb3e04d9cd998b95cb277bb2b812c4.js`

Initial sandbox restrictions blocked browser launch and two tooling checks; they
passed after authorized local reruns. The language inventory initially failed to
write a generated CSV, then passed a complete rerun. An incremental diagnostic web
export retained the fixture API address from Metro cache and was rejected. A clean
all-platform export replaced it, followed by a same-configuration rebuild for the
last timeout correction. Only the final inspected hashes above are evidence.

## Remaining Boundaries

Next: validate message-send server acknowledgements against sender, recipient,
payload and client operation ID. Actual staging idempotency remains unproven.

Physical iOS/Android camera, permission denial/revocation, notification shade,
incoming calls, audio focus/reset, keyboard, process death and low-memory behavior
remain untested. JavaScript exports are unsigned diagnostics without bytecode, not
installable App Store/Play builds. Existing Sentry organization/project configuration
warning remains open.

An OS picker that never resolves its promise is not forcibly dismissed here.
Interrupted converted/uploaded media ownership, abandoned remote media cleanup,
audio scratch retention, restart recovery before an upload is queued, project-bound
drafts, cross-runtime races, older queues and the broader app/admin plan remain open.
The five-second return limit may require adjustment based on real-device evidence.

## API References

React Native distinguishes iOS inactive, Android activities and Android blur without
an AppState change: [AppState](https://reactnative.dev/docs/appstate).
The installed Expo Audio types and native implementations were checked for recorder
status fields: [Expo Audio](https://docs.expo.dev/versions/latest/sdk/audio/).
These references establish API behavior, not acceptance of this app on a device.

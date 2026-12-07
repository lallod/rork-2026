# Local/demo message coordination and verified storage

Date: 2026-09-27. Local app implementation and isolated testing only. No backend changes, real-user data access, migration, deletion, publication, commit or push.

## Reproduced defect

Two independently loaded copies of the actual thread module shared one storage map. Concurrent appends both completed, but the final thread contained only the second message: `{ "writes": 2, "saved": ["second"] }`. The old promise queue coordinated one JavaScript runtime, not two browser tabs.

## Implemented

- Current web clients acquire a non-stealing, origin-wide Web Lock for the exact project/store record before reading or writing local threads, request decisions or send journals. Busy or unsupported browsers fail closed; they never fall back to an unsafe write. Existing same-runtime queues remain in place on native and web.
- Threads and requests use separate project-wide locks because their records contain multiple accounts/conversations. Send journals lock the exact project/account/recipient key. Nested request-to-thread and journal-to-thread work does not reacquire the same lock.
- Writes compare the observed snapshot immediately before saving and read back the exact expected bytes before reporting success. Changed data are preserved. Failed/unverified writes do not automatically clear drafts, finalize requests or discard pending attempts.
- Existing lost-acknowledgement recovery for send journals is retained, but now successful writes are verified as well. Multi-step request decisions and journal cleanup carry forward only confirmed snapshots.
- Account/focus guards are checked again around guarded writes, including cleanup after a confirmed local send.
- English/Sorani feedback is included. No visual redesign or live-message protocol change is included in this package.
- The expanded landscape test exposed stacked history/send errors consuming the recovery area's available height. Below 500px viewport height, history feedback now shares the existing scrollable recovery area with the send notice, keeping its retry/dismiss controls and the composer reachable. Portrait placement is unchanged.
- Projectless older stores remain quarantined and unopened. A user ID alone does not prove which backend environment an old record belongs to.

## Verification

| Check | Result | Evidence |
| --- | --- | --- |
| New actual-source coordination/storage cases | 33 PASS | `scripts/local-message-coordination-check.cjs` |
| Selected final-source scan stages | 18 PASS; 195 other stages NOT RUN | `tmp/master-scan/2026-09-27T02-53-58-229Z-90ae0a24/results.json` |
| Additional integration/read-receipt and final test-tool checks | 5 PASS; overlaps 3 stages above (20 distinct final-stage results in total) | `tmp/master-scan/2026-09-27T03-02-44-005Z-0846df65/results.json` |
| Final browser checks | 6 contexts PASS (5 mobile, 1 desktop) | `tmp/local-message-coordination-mobile-2026-09-27/results.json` |
| Final normal web/iOS/Android exports | PASS (unsigned local exports, not physical acceptance) | `tmp/local-message-coordination-export-2026-09-27` |

The selected stages include existing thread/request/send recovery, project isolation, story replies, foreground lifecycle, chat presentation/mobile feedback, language coverage, source checks, TypeScript and lint. This was not a complete master scan.

The new actual-source test suite is `scripts/local-message-coordination-check.cjs`. It covers independent runtimes, opposite request decisions, busy/unavailable locks, project/key isolation, same-runtime native queues, silent write loss, changed snapshots, missing readback, lost acknowledgements, nested operations, account departure and safe retry.

The existing project-isolation browser harness adds opt-in real second-tab locks and dropped-write fixtures. All external requests are blocked; private canaries remain unopened. It also retains inbox/request error states and narrow/landscape composer checks.

Final contexts: WebKit English 390x844 light, Chromium Sorani 360x800 light, WebKit Sorani 430x932 midnight, Chromium English 320x568 midnight, WebKit English 568x320 landscape, and Chromium English 1280x800 light. No page errors or forwarded remote requests. Landscape, 320px and Sorani screenshots were visually inspected. An initial harness assertion sampled the error while a retry briefly rendered loading; the layout assertion now polls the actual final bounds without weakening the bounds. The later landscape failure was an actual overlapping-controls defect and was fixed in the app, not bypassed with forced clicks.

An additional implementation check caught an outdated literal guard looking for an unrelated ternary instead of the current gift-button condition. The guard now checks the actual demo-only button, and two source-render cases verify its presence in demo and absence in live mode. The full chat mobile suite passes 38 cases. Initial test-only JSX transpilation was corrected; no production protection was removed to make the tests pass.

Final normal bundle identifiers: web `fec9ccbc15c71f27cbc5890773145a50`, iOS Hermes `e66e73a22822fd915819c3752cd2c479`, Android Hermes `32bfbf8c608188b144e7746186f49f78`. The diagnostic export is `entry-7adcb955fb55b8889ea57894228af28c.js`, built with process-only demo/E2E flags. No normal environment file was changed. The existing Sentry organization/project configuration warning remains; export success is not monitoring acceptance.

The existing normal preview at `http://127.0.0.1:8099/welcome` was independently checked with agent-browser: welcome content, navigation to sign-in, email/password fields, disabled empty submit, and no reported JavaScript errors. Screenshot: `tmp/local-message-coordination-normal-preview.png`. No extra permanent server was started; the agent test browser was closed.

## Remaining boundaries

- Web Locks coordinate cooperating current clients in the same origin/storage bucket. Old clients, extensions and arbitrary storage writes do not participate. Snapshot comparisons detect observed changes but are not atomic compare-and-swap against an uncooperative writer.
- Native coordination is still within one app runtime. Independent native runtimes/process termination, real disk failures and physical keyboard/screen-reader behavior are not accepted by browser tests or unsigned JavaScript exports.
- This is not whole-demo reset, old-data recovery or a retention policy. Proven account-specific cleanup of current shared message records, explicit handling of unprovable legacy data and related media ownership remain open.
- Wider app/admin work, authenticated staging/RLS tests, prepared SQL activation, provider configuration and signed native acceptance remain open. Passing this package does not mean the whole app is finished.

Primary technical reference: [Web Locks specification](https://w3c.github.io/web-locks/#dom-lockmanager-request).

# Language and Font Startup Readiness

Date: 27 September 2026. Scope: app frontend and isolated local verification. No backend changes, live account writes, deployment, commit or push.

## Findings and Changes

- The app previously rendered before its saved language was restored. The root now waits for language readiness, keeping the existing authentication guards underneath that boundary.
- Saved-language reads now handle missing/invalid values, rejection and a hung read. The read has a 3-second limit; fallback does not overwrite the stored preference. Late results cannot replace a newer explicit choice or update an unmounted provider.
- Language writes are serialized in selection order. A failed latest write retains the current session's choice and displays a translated device-persistence notice. Superseded write failures do not show stale alerts; queued work stops after unmount.
- Expo's web font registration can finish on Safari before the font files download. The new font hook verifies actual RudawRegular and SoraniBold face loads before reporting web readiness. Native keeps Expo's own font readiness path.
- Sorani startup waits for the fonts, a loading failure, or at most 2 seconds after language restoration. Failure/timeout uses readable system text; a later successful load can restore the preferred font. English does not wait for Sorani fonts.
- Startup readiness stays latched after the first screen. A later language switch does not remount navigation or discard its state.
- Splash dismissal moved from immediate root mount to the ready root's layout event, with rejected splash calls handled. The ready wrapper also surrounds the existing error boundary.

No font files, shaping rules, authentication contracts, backend permissions or native RTL-force policy were changed.

## Verification

- 30 actual-source startup cases pass, covering all three platforms, storage ordering/failures, time limits, stale results, strict effect replay, cleanup, font readiness and splash ordering.
- 14 existing Sorani font-contract checks pass.
- 13 selected master-scan groups pass; 204 other groups were not run in this continuation. Selected checks include translation coverage/formatting, startup, route authentication policy, existing message/lifecycle regressions, TypeScript and lint.
- Script validation passes for 350 scripts across 10 packages.
- 31 isolated browser scenarios pass: 21 startup scenarios, three protected guest-route scenarios, three recovery-route scenarios and four existing live-chat regressions. Startup runs use WebKit at 390x844 and Chromium at 360x800 and 320x568. Remote requests are intercepted; no real network writes occur.
- Normal web, iOS and Android JavaScript/Hermes exports succeed with demo and E2E authentication disabled. These are not signed native installers.
- The running development preview at <http://127.0.0.1:8099/welcome> opens and has no browser errors in the inspected session. The address is local to this computer.

Evidence:

- [Selected scan results](../tmp/master-scan/2026-09-27T05-16-43-224Z-e752396f/results.json)
- [21 startup browser scenarios](../tmp/language-startup-accepted-mobile-2026-09-27/results.json)
- [Guest route checks](../tmp/language-startup-guest-2026-09-27/results.json)
- [Password recovery checks](../tmp/language-startup-recovery-2026-09-27/results.json)
- [Live chat regressions](../tmp/language-startup-chat-regression-2026-09-27/results.json)
- [Final web/iOS/Android export](../tmp/language-startup-final-export-2026-09-27/)

The final normal web entry is `entry-6a358ac334911b9e8310a5179e302b62.js`; iOS is `entry-f47bb5f797a8f2edf0f70b13250d4584.hbc`; Android is `entry-1429865e5e67db5d19b11ec9592fafae.hbc`.

## Visual Evidence

The before run intentionally reproduces a failure: the welcome page is visible while Sorani labels are blank because font download is held. After the correction, the startup state remains readable and the app proceeds with the real font or a readable fallback.

- [Before: blank labels with held font](../tmp/language-startup-before-2026-09-27/webkit-390x844-sorani-held-font-before.png)
- [After: readable waiting state](../tmp/language-startup-accepted-mobile-2026-09-27/webkit-390x844-sorani-held-font-waiting.png)
- [After: loaded Sorani font](../tmp/language-startup-accepted-mobile-2026-09-27/webkit-390x844-sorani-held-font-ready.png)
- [After: font-timeout fallback](../tmp/language-startup-accepted-mobile-2026-09-27/webkit-390x844-sorani-held-font-timeout-fallback.png)
- [After: save-failure notice at 320x568](../tmp/language-startup-accepted-mobile-2026-09-27/chromium-320x568-write-failure-ready.png)

These four after screenshots were visually inspected. The save notice remains contained on the small viewport. Existing oversized Sorani welcome headings and multi-line primary buttons are still a separate polish item, not accepted as final visual quality by this change.

Local diagnostic samples: first normal Sorani content appeared at 979ms in WebKit, 700ms at Chromium 360px, and 717ms at Chromium 320px. With font download deliberately held, the bounded fallback appeared at 2881ms, 2700ms and 2693ms respectively. These single desktop samples are not physical-device performance measurements or a service-level guarantee.

The test records completed real `document.fonts.load` promises before first content. Merely inspecting the current FontFaceSet is insufficient because Expo can reparse its shared font style when an icon font registers later. Screenshots deliberately bypass Playwright's font-ready wait only in the isolated test process so failed/held-font states can be captured.

## Remaining Boundaries

- Physical iOS/Android startup, native splash behavior, process interruption, keyboard, screen readers, dynamic text and OS-level RTL behavior still require native acceptance.
- Measure formatter cold-load cost and actual low-end-device startup. The exported async formatter chunk remains about 930KB; this change does not establish its real-device cost.
- Compact the existing Sorani welcome hero and multi-line buttons while retaining the approved design and minimum touch targets; verify English/Sorani and both themes afterward.
- Sentry still reports missing organization/project configuration during export. Export succeeds, but monitoring setup is not complete.
- Other app/admin release gates, legacy recovery and staging/provider acceptance remain open in the main execution plan. Passing this focused scope is not whole-app launch approval.

# Welcome Page Mobile Polish

Date: 27 September 2026. Scope: existing welcome-page frontend, translations and isolated tests. Backend contracts, authentication, font files and approved imagery are unchanged. Nothing published, committed or pushed.

## Changes

- Reduced the hero heading from 42/45 to a fixed 30/42 font size/line height. Removed the forced line break so both languages can wrap naturally. Font size is not scaled with viewport width and text is not truncated.
- Shortened the primary label to a translated "Get started", retaining an explicit create-account accessibility label and the same registration route. Removed the decorative arrow from this small action and gave both actions equal space.
- Hero actions now measure 48 points high at normal text size on all three tested portrait phone sizes. Controls can grow with enlarged text instead of clipping.
- Reduced the hero's minimum height while retaining natural content growth, the existing image, cultural markers and reduced-motion behavior. More of the page below is visible on short screens.
- Connected page, detail-window and content colors to the existing light/dark theme. The previous welcome page stayed light even with the dark theme saved.
- Improved supporting-copy typography and card wrapping. Feature cards keep their full-card touch action; the minimum width allows a single column when necessary.
- Detail windows now fit available safe-area height, use a bounded image height and scrollable copy, and stay at most 560 points wide. Close/start controls retain 48-point minimum height. The previous 420-point minimum could exceed a landscape screen.

## Measured Before and After

Measurements are browser CSS points at default text size, not physical-device acceptance.

| View | Before | After |
| --- | --- | --- |
| Sorani, WebKit 390x844 heading | 180 high, four lines | 84 high, two lines |
| Sorani, WebKit 390x844 actions | 111 high | 48 high |
| Sorani, Chromium 360x800 actions | 111 high | 48 high |
| Sorani, Chromium 320x568 heading | 180 high | 126 high, three natural lines |
| Sorani, Chromium 320x568 hero | 542 high | 397 high |
| English, Chromium 320x568 heading | 180 high | 84 high |

Matching screenshots:

- Sorani/iPhone-size [before](../tmp/welcome-polish-before-2026-09-27/webkit-390x844-ckb-kurdlove-welcome.png) and [after](../tmp/welcome-polish-final-mobile-2026-09-27/webkit-390x844-ckb-kurdlove-welcome.png).
- Sorani/small dark screen [before](../tmp/welcome-polish-before-2026-09-27/chromium-320x568-ckb-midnight-welcome.png) and [after](../tmp/welcome-polish-final-mobile-2026-09-27/chromium-320x568-ckb-midnight-welcome.png).
- [Dark landscape details](../tmp/welcome-polish-final-mobile-2026-09-27/webkit-844x390-ckb-midnight-details.png).
- [Small enlarged-text details](../tmp/welcome-polish-final-mobile-2026-09-27/chromium-320x568-ckb-midnight-large-text-details.png).

## Verification

- 12 new actual-source tests cover both themes, touch targets, bounded hero sizing and safe-area/detail sizing at five screen heights. Registered as `welcome_mobile_polish` in the master scan.
- 11 selected scan groups pass; 207 other groups were not run in this continuation. Includes translation/font coverage, startup regressions, route/auth policy, buttons, implementation checks, TypeScript and lint. [Final scan results](../tmp/master-scan/2026-09-27T05-47-29-005Z-76a72ab4/results.json).
- 24 before measurements and 24 final browser scenarios cover English/Sorani and light/dark across WebKit 390x844, Chromium 360x800 and 320x568, WebKit 844x390 landscape, desktop 1440x1000 and 150% text enlargement at 320x568. Browser text enlargement is not native Dynamic Type.
- Final scenarios verify no horizontal overflow or clipped hero text, minimum touch sizes, compact default-size headings/actions, registration/login routes, all four detail windows, close and modal-to-registration navigation. Screenshots wait for detail-opening animation completion. Remote requests are intercepted; no account creation or real network writes occur. [Final browser results](../tmp/welcome-polish-final-mobile-2026-09-27/results.json).
- Normal web/iOS/Android JavaScript/Hermes exports pass with demo/E2E authentication disabled. [Final export](../tmp/welcome-polish-final-export-2026-09-27/). These are not signed installers or store submissions.
- The old port 8099 preview served older welcome content during verification. A fresh local-only Expo preview was started from the current app on port 8100; older servers were not terminated.

## Remaining Work

- Physical iOS/Android safe areas, screen readers, dynamic text, touch/keyboard behavior and performance still need device acceptance.
- Footer navigation, unverified social labels and static detail wording were subsequently addressed in [the public-documents follow-up](kurdlove-welcome-public-documents-2026-09-27.md). Public documents still need final operator/support configuration and approved Sorani translations; live content administration was not changed.
- The local Expo server reports available dependency updates; evaluate them separately rather than mixing package upgrades into this visual fix. Sentry organization/project setup still warns during export.
- Wider app/admin, staging/provider, recovery and release gates remain open. This report does not declare the whole app ready for publication.

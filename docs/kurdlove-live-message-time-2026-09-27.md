# Live Message Time, Language, Chat Return and Contrast

Date: 2026-09-27. Scope: client presentation and message-screen lifecycle only.

## Changes

- Live messages keep canonical UTC instants in the display model instead of cached, preformatted clock labels. Original server rows, microsecond history cursors, message IDs and ordering are unchanged.
- Chat bubbles format using the current interface language and detected device time zone. Day separators use the same zone, including when midnight moves to another local day.
- A focused message screen rechecks the device zone on foreground/window focus and once per minute while active. It stops in the background, on Android blur, on route departure and on unmount. The observer performs no network or storage writes.
- Local/demo inbox timestamps use the same explicit zone. Live inbox relative labels are unchanged; elapsed minutes/hours are not timezone-dependent.
- Old ambiguous local text timestamps remain unchanged. No dates or time zones are invented for them.
- Own-message timestamps and both delivery/read receipt icons use the existing theme's `primaryButtonText` color. Bubble colors, type sizes and layout are unchanged.

## Additional Reproduced Defect

Returning from language settings to a cached conversation exposed a history error. The initial foreground snapshot allowed history to begin before its mounted generation was ready. The request then correctly failed its stale-generation guard, but the user had to retry manually.

The foreground hook now starts inactive and publishes the real active state after mounting. This delays the first read until the guard is ready; it does not weaken account, route, background or stale-completion protection.

- Before: `tmp/live-message-time-before-2026-09-27/webkit-390x844-kurdlove-before-return-fix.png`.
- Diagnostic retry succeeded with the same isolated fixture, without changing server rows.
- The new cached-profile source regression failed before the change and passed afterwards.

## Reproduced Contrast Defect

The dark theme used translucent white timestamps and receipt marks on mint message bubbles. The actual rendered timestamp failed the 4.5:1 text threshold; the unread receipt used only 40% white opacity. Both now use the semantic foreground already used by the message text. The light theme receives the same correction.

- Failing measured sample: text `rgba(255,255,255,0.55)`, receipt `rgba(255,255,255,0.4)`, background `rgb(102,180,134)`.
- Before: `tmp/live-message-time-contrast-before-2026-09-27/chromium-320x568-midnight-failure.png`.
- Browser checks measure rendered timestamp contrast at 4.5:1 minimum and single/double receipt contrast at 3:1 minimum.

## Source Verification

- `live-message-time-check.cjs`: 51 checks pass. Includes frozen cache objects, UTC offsets/microseconds, English/Sorani with native and fallback locale formatting, midnight boundaries, repeated DST clock hours, lifecycle cleanup and both Android resume event orders.
- `message-foreground-check.cjs`: 58 checks pass, including the new pre-mount cached-profile regression.
- Final source scan: 22 selected stages pass in `tmp/master-scan/2026-09-27T04-53-46-364Z-539fb4d4/results.json`; 194 stages were not run in that selection. Includes local time regressions, account/history/receipt guards, pagination, refresh budget, mobile chat, language coverage, TypeScript and lint.
- Seven additional shared-lifecycle groups pass in `tmp/master-scan/2026-09-27T04-42-27-962Z-28c6e232/results.json`: message requests, story recovery, native-media lifecycle guards, image/account safety, local chat storage, moderation storage and completed-request cleanup. These ran before the presentation-only contrast change. There are 29 distinct selected stages across the two scans, not a full master scan.
- Package script integrity passes again after extending the browser contrast checks: 350 scripts across 10 packages.
- Five final-source local/demo browser contexts pass in `tmp/live-message-time-local-final-2026-09-27/results.json`: WebKit 390x844 and 430x932, Chromium 360x800 and 320x568, and WebKit 568x320 landscape. Covers English/Sorani, three zones, send/reopen/inbox, old-label preservation and rotation. No real network writes.
- Four normal-build live browser contexts pass in `tmp/live-message-time-verified-mobile-2026-09-27/results.json`: WebKit 390x844 and 430x932, Chromium 360x800 and 320x568, both themes. Covers language changes through real settings controls, repeated cached conversation re-entry, three device zones without reload, matching day separators and bounded mobile layout. No unexpected writes or browser errors.
- Measured timestamp and both receipt contrasts: 7.88:1 in the light theme and 7.31:1 in the dark theme.
- An earlier live-fixture run against the diagnostic E2E-auth export failed at profile loading because that build deliberately bypasses the real session loader. It is not counted as acceptance. The normal-build run above passes without changing production authentication. Local/demo tests use their separate diagnostic export.

## Final Build and Screenshots

Normal web/iOS/Android exports pass in `tmp/live-message-time-verified-export-2026-09-27`, with demo access and E2E auth explicitly disabled. These are JavaScript/Hermes exports, not signed native installers or device acceptance.

- Web: `entry-c74dc9a07bdfa445b46903e3776f2dc1.js`.
- iOS: `entry-5209e79d07a28a7dd320e9a53d09b76f.hbc`.
- Android: `entry-30ce219887a3abe118728e74b30438cc.hbc`.
- [After: dark Sorani chat at 320x568](../tmp/live-message-time-verified-mobile-2026-09-27/chromium-320x568-midnight-sorani-oslo.png).
- [After: light Sorani chat at 390x844](../tmp/live-message-time-verified-mobile-2026-09-27/webkit-390x844-kurdlove-sorani-baghdad.png).
- [Local/demo landscape at 568x320](../tmp/live-message-time-local-final-2026-09-27/webkit-568x320-light-Asia-Baghdad-sorani.png).

Status: locally verified for this scope. The separate diagnostic web export used by the five local/demo browser checks is `tmp/live-message-time-contrast-demo-export-2026-09-27`.

## Test Boundaries

Browser tests use fabricated accounts and intercepted backend responses. No real backend request or WebSocket is forwarded. Changing language writes only to an in-memory preference fixture. Screen navigation uses the real app controls in the same document; source tests separately verify rendering from an unchanged cached message object.

Chromium timezone changes use its emulation command without reloading. WebKit tests simulate the device-reported zone through a test-only Intl wrapper, with real explicit-zone formatting. Neither is proof of iOS/Android native timezone notification behavior.

Physical Hermes behavior, keyboard/safe areas, dynamic text, screen readers, OS locale/timezone changes and startup performance remain open. Other calendars, legacy-data recovery, staging and the broader app/admin release plan remain open. Existing Sentry organization/project configuration warning remains unresolved here.

No backend, database, account, admin settings or deployment changes. No commit/push or publication.

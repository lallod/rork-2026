# Explicit cleanup of saved demo requests

Date: 2026-09-27. Local implementation and isolated verification only. No publication, commit/push, backend change, real account deletion or administrator changes.

## Implemented

- The demo Delete Account page has a separate Saved demo requests section. Review displays the exact count, scope, retained data and irreversible effect before an explicit Remove action. Keep requests makes no storage changes.
- Only the current exact demo owner and configured project's validated moderation queue can be removed. Reports, verification requests and deletion requests are included, including retained hidden QA rows. Profiles, messages, sessions, other owners/projects and older unlinked data are excluded.
- The review holds private exact bytes; callers cannot alter its scope/count. New or edited records invalidate it. Account departure, route blur, backgrounding and unmount invalidate the UI review. Double presses are guarded. No cleanup runs automatically on opening, saving a deletion request or restarting the app.
- Actual removal is followed by read-back. Failure or an uncertain acknowledgement is never reported as success. A new explicit read-only review can show whether anything remains; there is no automatic retry deletion.
- Current web builds coordinate reads, appends and cleanup through the same non-stealing origin-wide Web Lock. A busy/unsupported browser fails closed with translated feedback. Native execution retains the existing single-runtime queue.
- Corrupt envelopes and older global queues block cleanup and remain untouched. Legacy payloads and foreign account/project payloads are not opened by this flow.
- English/Sorani feedback, localized counts, RTL layout, compact outlined icon buttons and 48px minimum height are included. The demo edit-profile entry no longer promises permanent account deletion.

## Verification

| Check | Result | Evidence |
| --- | --- | --- |
| New actual-source cleanup/control cases | 43 PASS | `scripts/local-moderation-cleanup-check.cjs` |
| Existing local request storage cases | 61 PASS | `scripts/local-moderation-storage-check.cjs` |
| Existing report safety cases | 49 PASS | `scripts/report-draft-safety-check.cjs` |
| Selected local scan stages | 12 PASS; 200 other stages NOT RUN | `tmp/master-scan/2026-09-27T02-08-23-175Z-c10e7d22/results.json` |
| Mobile-browser fixtures | 5 contexts PASS | `tmp/demo-request-cleanup-mobile-2026-09-27/results.json` |
| Normal web/iOS/Android exports | PASS (unsigned local exports, not device acceptance) | `tmp/demo-request-cleanup-export-2026-09-27` |

The selected scan includes source syntax, language coverage, buttons, runtime policy, settings accounts, report drafts, moderation storage/cleanup, foreground lifecycle, TypeScript and lint.

Browser contexts: WebKit English 390x844 light; Chromium Sorani 360x800 light; Chromium English 320x568 midnight; WebKit Sorani 430x932 midnight; WebKit English 568x320 landscape. Tests include review/cancel, changed content, a real second-tab lock, exact removal, lost acknowledgement, corrupt data and unopened legacy/foreign canaries. Nonlocal network access was blocked; zero network writes or page errors. Screenshots of confirmation, changed data, successful cleanup and legacy/error states are in the result directory; the narrow, Sorani and landscape captures were visually inspected.

Diagnostic web bundle: `entry-cc1f3d0a53ba5bc8956c8aafe947ddea.js`, built with process-only demo/E2E flags into `tmp/demo-request-cleanup-demo-export-2026-09-27`. Normal configuration was not edited.

Normal export bundle identifiers: web `25c04470563f13d53b50b7734bab5328`, Android Hermes `55c18d196c774441701ab614ae67821a`, iOS Hermes `610ad1d6d87314eb7e06ad4a7d855568`. The existing missing Sentry organization/project configuration warning remains; a successful export is not monitoring acceptance.

Normal dev preview verified with agent-browser at `http://127.0.0.1:8099/welcome`: populated welcome view, working navigation to sign-in, empty email/password inputs and disabled empty-submit button, no reported JavaScript errors. Screenshot: `tmp/demo-cleanup-normal-preview.png`. Port 8098 was already occupied and was left untouched. New normal preview PID 5020 uses the normal environment, without diagnostic/demo overrides. Initial navigation timed out during the first Metro build; after the 24-second bundle completed, the same page loaded and the checks passed.

Initial diagnostic checks caught an unescaped apostrophe, an incompatible external navigation import and a technical `local` string picked up by the JSX translation scanner. All were corrected before the final successful scan and browser run; no compatibility check or translation guard was disabled.

## Boundaries and remaining work

- This is not whole-account/demo reset. Shared/projectless messages, drafts, profile data, local content and other legacy stores still need independently proven ownership and deletion/recovery contracts.
- The scope uses the existing exact demo identity, not new authentication guarantees for local mode.
- Web Locks coordinate cooperating current builds in the same origin, not old clients, extensions or arbitrary storage writes. Comparison detects observed outside changes but is not atomic compare-and-swap. Native multi-runtime/process coordination and process-death acceptance remain open.
- Browser failure/acknowledgement fixtures are not real iOS/Android disk or OS acceptance. Physical screen readers, dynamic type, background/process termination and signed builds remain required.
- Explicit legacy reconciliation/export/repair and retention policy remain open. No automatic migration, blind cleanup or claim that the whole app is finished.
- Wider staging/database/RLS, pending SQL activation, notifications, media ownership, admin/integrations and native release gates remain unchanged.

Primary technical references: [Web Locks specification](https://w3c.github.io/web-locks/) for origin-scoped cooperative locking; [Expo Router SDK 56+ migration](https://docs.expo.dev/router/migrate/sdk-55-to-56/) for avoiding external React Navigation imports. The implementation follows the app's existing `expo-router` imports.

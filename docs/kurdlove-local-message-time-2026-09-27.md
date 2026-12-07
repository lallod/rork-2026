# Local message times and landscape chat

Date: 27 September 2026.

## Scope

This continuation addresses new local/demo message timestamps and a reproduced
low-height chat layout defect. It does not change backend contracts, real account
data, administrators, authentication, stored legacy records or publication.

- New local chat messages, story replies and accepted requests store a UTC ISO
  instant, not an already translated clock label.
- Chat bubbles and the local inbox format that instant using the selected app
  language and current device time zone. Language changes trigger fresh display
  without rewriting the message store.
- Only the exact UTC representation produced by new messages is parsed. Older
  display labels, malformed values and other unproven formats remain unchanged.
  No date or time zone is guessed for legacy data.
- Durable send attempts and prepared request decisions retain their original
  timestamp and message ID on retry, including uncertain acknowledgement/restart.
- Consecutive messages are grouped by actual UTC minute. Equal clock labels on
  different days or on a repeated daylight-saving hour do not merge new messages.
- Below 500 points of window height, optional quick replies are hidden and the
  multiline input uses a compact, scrollable height. Send, microphone and tool
  targets retain 48-point dimensions. Safety and error feedback remain available.
- Portrait quick replies return when the viewport grows. No new visible copy or
  translation keys are introduced.

## Reproduced Layout Defect

The first actual-app WebKit run at 568x320 failed: the optional reply strip
consumed the remaining conversation height. Hiding it restored the history, but
manual screenshot review found the tall Sorani input still clipped the newest
short message. Compact input padding/height corrected that second defect.

The final browser check asserts the newest short message and its time are inside
the visible history, the composer does not overlap it, and there is no horizontal
page overflow. It also rotates an open Sorani chat and returns to portrait.

- Before: `tmp/local-message-time-landscape-diagnostic-2026-09-27/webkit-568x320-light-Asia-Baghdad-failure.png`.
- After: `tmp/local-message-time-mobile-2026-09-27/webkit-568x320-light-Asia-Baghdad-english.png`.
- Sorani: `tmp/local-message-time-mobile-2026-09-27/webkit-568x320-light-Asia-Baghdad-sorani.png`.
- Rotation: `tmp/local-message-time-mobile-2026-09-27/webkit-390x844-light-Europe-Oslo-rotated.png`.

## Verification

- `scripts/local-message-time-check.cjs`: 88 source-executed checks for both
  languages, three time zones, normal/fallback formatting, daylight-saving
  boundaries, exact legacy preservation, grouping, all four local message types,
  inbox display, retry journals, accepted requests and uncertain story replies.
- `scripts/chat-mobile-polish-check.cjs`: expanded with 25 cases for optional
  reply visibility and preserved compact touch targets, 63 cases in total.
- All 21 selected local scan groups pass on the final application source,
  including translation coverage, implementation checks, existing message/draft
  regressions, TypeScript and lint. 194 other groups were not run in this focused
  continuation. Evidence:
  `tmp/master-scan/2026-09-27T04-09-45-275Z-9bd61ebf/results.json`.
- Five isolated actual-app browser contexts pass language changes through the
  real settings UI, sends, inbox display, reopening, preserved bytes and layout:
  WebKit 390x844 light Oslo, Chromium 360x800 light Baghdad, Chromium 320x568
  midnight New York, WebKit 430x932 midnight Oslo and WebKit 568x320 light Baghdad.
  Every context covers English and Sorani. External requests are blocked, with
  no page errors or attempted network writes.
  Evidence: `tmp/local-message-time-mobile-2026-09-27/results.json`.
- Six existing chat/inbox/request browser contexts pass against the same final
  diagnostic export, covering retry recovery, preserved drafts, unknown stores,
  compact feedback and tools in English/Sorani, light/dark and landscape/desktop.
  Evidence: `tmp/local-message-time-polish-regression-2026-09-27/results.json`.
- The normal local preview on port 8099 opens welcome and sign-in without
  JavaScript errors. Empty sign-in is disabled; no account action is submitted.
- Final diagnostic web export: `tmp/local-message-time-demo-export-2026-09-27`.
  Web entry: `a6132ab32642fc3383846fdfed2998ef`.
- Final normal web/iOS/Android export passes without diagnostic flags:
  `tmp/local-message-time-export-2026-09-27`. Web entry
  `f0d6b28cfa6be0a6c59969b3c5dc1f11`, iOS Hermes
  `24f0ac5fbd6942e2e1354cad11038b4e`, Android Hermes
  `eaa270aa5ffecfce180de12480ec93c4`. The existing Sentry configuration
  warning remains; no deployment or signed native build was performed.
- Package-script integrity, syntax checks for the new test scripts and scoped
  tracked-file whitespace checks pass. Unrelated worktree changes are preserved.

## Remaining Boundaries

This is not whole-app release approval. Legacy display labels intentionally stay
as originally stored. Existing live-message mapping/cache formatting is not
redesigned here. No local date headers, history reordering or automatic timestamp
migration were added.

Physical iOS/Android keyboard, enlarged system text, screen readers, process
death and Hermes locale behavior still require device acceptance. Time-zone
changes while the app stays open, formatter startup cost and additional calendar
requirements need separate checks. Browser rotation is not native keyboard proof.

Legacy ownership/recovery, wider local/demo retention, prepared database changes,
real-provider/staging concurrency and the broader app/admin plan remain open.
The existing Sentry organization/project warning is still unresolved. JavaScript
and Hermes exports are not signed native builds. Nothing was committed, pushed
or published in this continuation.

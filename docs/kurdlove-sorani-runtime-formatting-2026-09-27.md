# Sorani runtime formatting

Status: implemented and verified locally, 27 September 2026 (Europe/Oslo).
No backend, provider configuration, real user data, commit/push or publication changes.

## Confirmed problem

In Chromium with Norwegian device language, both date and number formatters reported
no support for `ckb-IQ`. Asking native Intl for Sorani silently selected Norwegian.
WebKit supported Sorani. Therefore zero missing translation strings did not prove
correct runtime dates, times, amounts or currency formatting.

## Implementation

- The existing `formatAppDate`, `formatAppTime` and `formatAppNumber` helpers now
  choose a private Sorani formatter only when their native constructor lacks the locale.
- English and supported native Sorani continue through native Intl. Neither global
  Intl constructors nor Date prototype methods are replaced.
- Locked FormatJS versions provide the formatter implementation, CLDR Sorani locale
  data and complete IANA time-zone data. The generator captures upstream registration
  scripts in an isolated VM, retains MIT licenses and verifies the generated data hashes.
- Date fallback explicitly reads the current device time zone on each call unless
  the caller supplies a zone. It does not assume UTC or cache the initial device zone.
- Invalid date values retain the existing empty-string behavior; caller options and
  stored timestamps are not rewritten. Explicit numbering and hour-cycle options remain supported.
- Generated standard locale/time-zone datasets have a separate verification command;
  they are excluded individually from the application-translation inventory.

The private constructor/data approach follows the capabilities documented in
[FormatJS DateTimeFormat](https://formatjs.github.io/docs/polyfills/intl-datetimeformat/).
Its documented default is UTC, which is why passing the device zone explicitly matters.

Relevant source: `rork-2026-main/expo/lib/i18n/index.ts`, `formatters.ts`,
`format-data/`, and `scripts/i18n-format-data.cjs`.

## Final verification

- 144 source-based checks pass: native and forced-fallback paths, active language
  switching, date/string/number inputs, invalid values/options, combined date/time,
  date/time styles, hour cycles, numbering, percentages, currencies and global isolation.
- Six isolated browser contexts pass 69 shared cases each: Chromium and WebKit with
  Norwegian/English device language, including forced fallback in WebKit. UTC, Baghdad,
  Oslo, New York, Kathmandu, Chatham, Lord Howe and Berlin date/DST boundaries are checked.
  Chromium also changes the device time zone while the same page stays open.
  Evidence: `tmp/sorani-formatting-2026-09-27/results.json`.
- Four actual-app API-fixture scenarios pass at 320, 360, 390 and 430 px. The old
  message timestamp is fixed for the test and must display Sorani/English from the app
  language, plus the correct Oslo time despite Norwegian browser language. Existing
  retry, stop, export, stale-state and draft-preservation assertions still pass.
  Evidence: `tmp/sorani-formatting-app-mobile-final-2026-09-27/results.json`.
- Two ordinary Supabase-fixture chat regressions pass, including older-history retry
  and preserved scroll position (4 px movement).
  Evidence: `tmp/sorani-formatting-supabase-regression-2026-09-27/results.json`.
- Final selected scan: 10 PASS, 196 other stages not run. Includes language inventory,
  data provenance, formatting, script syntax, runtime policy, type/lint checks, saved
  message recovery, asset budgets and the performance contract.
  Evidence: `tmp/master-scan/2026-09-26T22-24-52-731Z-d5a7d5d7/results.json`.
- Active translation inventory remains 3,208 user-visible sources, zero missing.
  That is static coverage, not human Sorani proofreading or whole-app acceptance.
- Fresh normal web/iOS/Android JavaScript/Hermes exports pass:
  `tmp/sorani-formatting-normal-export-2026-09-27`.
  Web entry `8a46f57ab60808cfe4bbe547c27afc37`, iOS
  `b71ea3a8e532707e320862bb237131bd`, Android `23bd1a9213ae5301d7d574e61b911766`.
  These are not signed native builds or physical-device tests.
- API fixture web entry: `1506f7095d1c81f8a27d580168b59352`.
- Preview restarted on localhost:8098; welcome-to-sign-in navigation and browser
  errors checked. No page errors. Existing missing Sentry organization/project
  configuration warning remains. `git diff --check` passes.

Initial harness runs exposed missing extensionless module aliases, a duplicate
browser time-zone override, and an overly strict combined-date pattern assertion.
Those test setup issues were corrected. Final tests retain exact date/time components,
locale checks, DST comparisons and global-integrity assertions; no product failure is hidden.
Native and fallback CLDR versions can legitimately choose different field ordering
and punctuation when combining date and time.

## Screenshots

Before: `tmp/uncertain-message-stop-verified-mobile-2026-09-26/chromium-ckb-360-kurdlove-review.png`.
After: `tmp/sorani-formatting-app-mobile-final-2026-09-27/chromium-ckb-360-kurdlove-review.png`.
Dark Sorani: `tmp/sorani-formatting-app-mobile-final-2026-09-27/webkit-ckb-430-midnight-review.png`.
The Sorani screenshots were visually inspected for wrapping, order and overlap.

## Cost and remaining gates

- The API web entry grows from 8,419,927 to 10,044,939 bytes; gzip grows from
  1,721,605 to 1,974,133 bytes (+252,528). The complete zone table prevents silently
  incorrect times for users outside a small popular-zone list. Real-device startup,
  memory and long-chat rendering performance still need measurement.
- This covers current English/Sorani app helpers and their current Gregorian date
  use. It does not establish optional non-Gregorian calendar support, future-language
  locale fallbacks or every operating-system locale implementation. New languages
  need their own runtime coverage as well as translated strings.
- Some existing local/demo message records store only a formatted `timestamp`
  string. They cannot be reliably reformatted after a language/time-zone change.
  Preserve those records; add a validated canonical instant for new local messages
  and a non-destructive display fallback in a separate storage-contract change.
- Native Hermes rendering, font shaping, screen readers and real iOS/Android clock/
  language changes are still physical-device gates. Third-party pickers/OS dialogs
  are not covered by these custom formatter helpers.
- Update locked FormatJS/time-zone data intentionally and rerun the provenance and
  date-boundary tests when calendar/time-zone rules change.
- Next local priority: project isolation for drafts/recovery copies/deletion markers,
  then outbox retention/account deletion and the remaining mobile presentation work.
  Real server/RLS/concurrency acceptance, prepared-but-unapplied AI migrations,
  integrations, admin release checks and the wider three-part plan remain open.

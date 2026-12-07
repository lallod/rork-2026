# KurdLove: ten additional verified defects

Date: 2026-09-11. Scope: active Expo app and web-admin client code only.

These are ten newly reproduced defects, not proof that only ten defects remained. Each regression group failed against the original implementation before its fix and passes afterward. Tests use synthetic inputs and isolated local adapters; no real account, database, payment or provider was changed.

## Findings and fixes

| # | Area | Reproduced before the fix | Local correction |
| --- | --- | --- | --- |
| 1 | Link and photo-reference validation | `https://?` passed HTTP validation; a local photo URI with an invalid trailing suffix passed image validation. | Parse HTTP URLs, require a hostname, reject embedded whitespace/control characters and require complete image references. Valid local, content, photo-library, blob and data-image forms remain supported. |
| 2 | Service maps | `East London, South Africa` received the London/UK latitude, `51.5074`. | Match complete city aliases and compatible country/region components. Ambiguous input keeps its original search query without an invented pin. Explicit coordinates retain their existing bounds checks. |
| 3 | Paid-membership display | An `active` gold membership whose stored expiry was yesterday still produced unlimited likes. The store-verification polling helper had the same defect. | Both paths use the same expiry-aware predicate, matching the existing database period-end rule. Active/restored entries without a period end retain existing lifetime/no-expiry behavior. No provider or entitlement row is edited. |
| 4 | Registration/profile drafts | A delayed save completed after `clearAuthRegistrationDraft`, recreating deleted registration data. The onboarding draft used the same unsafe ordering. | Serialize reads, writes and removal by storage key. Capture the saved snapshot when invoked, preserve last-write order and recover the queue after storage failures. |
| 5 | Event capacity | `1.5` became one attendee; `10people` became ten. | Require a complete decimal integer and safe numeric range before applying the existing 1-10,000 limit. Invalid input follows the existing translated validation message. |
| 6 | Admin daily charts | Just after midnight in Oslo, today's label used a different calendar day from its UTC bucket key and omitted today's records. | Use local-calendar keys consistently with local labels, construct buckets at noon across DST, and skip malformed timestamps rather than throwing. |
| 7 | Admin age statistics | On September 11 in Los Angeles, a September 12 birthday was considered to have happened already. Invalid calendar dates also rolled forward. | Parse stored birthdays as calendar dates, validate the round trip and exclude ages below 18 from the chart labeled 18+. No birthday or identity data is changed. |
| 8 | Admin revenue summary | USD 10 plus EUR 20 appeared as `$30`; decimal amounts were also rounded away in the total. | Aggregate successful transactions by currency and show each total with two decimal places, using the existing `amount_cents` storage convention. Missing/invalid monetary data is shown as unavailable, never relabeled USD. No exchange rate is invented. |
| 9 | Inline image uploads | `data:image/...` returned before the image-verification and JPEG-sanitization path. | Route inline images through the same signature, byte-size, dimension and JPEG re-encoding checks as local files. Oversized inline images fail before decoding; rejected images never reach the upload API. |
| 10 | Admin preference editors | Missing `notification_preferences` and `privacy_preferences` initialized as arrays because a generic `_preferences` rule ran first. | Apply the object defaults before the array rule. Actual multi-select preference fields remain arrays. |

## Verification

- `node scripts/final-edge-cases-check.cjs`: all ten regression groups pass, including valid-input controls, expiry boundaries, cancelled subscriptions, delayed storage, failed storage recovery, event limits, DST, invalid dates, currency separation and inline-image rejection.
- Original baseline: ten failing groups, recorded before the production edits. Representative actual-versus-expected values are in the table above.
- Final selected master scan: **23 PASS**, no finding/error/timeout; **78 other registered stages not run** in this selection.
- Evidence: `tmp/master-scan/2026-09-11T15-02-08-886Z-3645b8e9/results.json` and `summary.md`.
- The initial broad run had 22 PASS and one translation-classification error. Two lowercase internal map aliases were incorrectly considered UI copy. The exclusion is limited to the map-matching fields; a regression assertion keeps visible map area/address labels in translation review. The complete selected scan then passed.
- Expo TypeScript and lint pass. The selection also covers existing media, membership contracts, account isolation, session races, privacy storage, events, services, routes, buttons, network, runtime, secrets and Sorani checks.
- `pnpm web:build`: PASS, including admin compilation, type validation and all 11 generated static pages. Sentry upload and telemetry were disabled for this local build.
- Fresh Expo web export: PASS, 3,963 modules, with demo/E2E authentication disabled and no publication. This is a JavaScript/web build, not a signed iOS/Android binary.
- Fresh Expo artifact secret scan: PASS. Two JavaScript bundles were inspected using raw and decoded-string pattern checks. No known-secret values were available for exact-value comparison in this run. Main bundle SHA-256: `3ebba23e1e05240ad49ff17c668be74966fbfce4ba4c1e42a8b6c23505c54bac`. This separate check did not inspect admin build artifacts or native binaries.
- Windows-aware whitespace check: `git -c core.whitespace=cr-at-eol diff --check` passes. The unconfigured check flags embedded CRLFs in generated translation CSV fields; no Git configuration or source text was changed to suppress these. Existing unrelated worktree edits remain intact.
- React/Next review: no new effects, listeners, fetch waterfalls, external dependencies or client/server boundary changes. The edits use existing form validation and translated messages. No layout redesign or browser/device visual sweep was performed in this round.

The new test is available as `pnpm active-app:edge-cases-check` and as the default-local master-scan stage `final_edge_cases_behavior`. No test makes a network request or creates an admin account.

## Source locations

- `rork-2026-main/expo/lib/validation/urls.ts`
- `rork-2026-main/expo/lib/services/mapInfo.ts`
- `rork-2026-main/expo/lib/social/datingLimits.ts` and `lib/api/membership.ts`
- `rork-2026-main/expo/lib/onboarding/onboardingDraft.ts`
- `rork-2026-main/expo/lib/events/capacity.ts` and `app/create-event.tsx`
- `rork-2026-main/expo/lib/media/uploadMedia.ts`
- `apps/web/app/admin/page.tsx` and `apps/web/lib/admin/revenue.ts`
- `scripts/final-edge-cases-check.cjs`

## Remaining acceptance checks

1. On iPhone and Android, pick real photos, including local-library and inline-image flows; verify upload results and rejection of invalid media. The isolated image test uses a mocked decoder and does not prove physical native decoding.
2. Exercise registration completion, interrupted storage and reopening the app on a device. The queue tests cover one JavaScript runtime with delayed/failing storage, not OS crashes or coordination between separate browser tabs.
3. In the approved store sandbox, verify expired, cancelled, restored and lifetime memberships after refresh. Client predicates do not replace server authorization or actual store delivery.
4. Review admin charts and totals using representative staging records and real locales. Currency aggregation is not accounting reconciliation; it only describes the loaded transaction sample.
5. Existing production-parity, physical-device, provider, accessibility and release gates are now tracked in [PLAN.md](../PLAN.md). This historical round did not rerun their live checks.

No deployment, EAS update, Git commit/push, migration, account creation, role change, password reset or MFA change was performed.

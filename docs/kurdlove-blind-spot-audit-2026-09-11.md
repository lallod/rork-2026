# KurdLove: blind-spot audit

Date: September 11, 2026. Scope: new adversarial local tests, not a repeat of the earlier checklist. No accounts, roles, database rows, provider settings, deployment, commit, or push changed. The existing single admin account is untouched.

## Confirmed and fixed locally

| Priority | Finding | Fix and evidence |
| --- | --- | --- |
| High | A delayed 401 in the API compatibility client could expire a newer login. A delayed token read could restore a signed-out credential; overlapping persistence writes could leave the older credential on disk. | Session revision checks, serialized persistence, an explicit loaded/null state, and an expiry notification guarded against a newer login. Custom request authorization no longer expires unrelated stored credentials. Twelve web/native-storage fixture cases pass. |
| High | A private data export could open the native share sheet after the account changed while the export or sharing-availability check was pending. Same-day exports reused one cache filename. | Account-change listener and pre-share identity checks; unique native filenames. Export listeners are released on completion/failure. Five isolated cases pass. This does not solve cache retention after sharing, below. |
| High | App/admin monitoring retained relative recovery URL fragments and some credential-bearing error strings. Server/edge exception text and breadcrumbs had less filtering than the client. Performance transactions did not use the error-event privacy hook. | Both event hooks now strip request payloads, credential-bearing URL components, known credential patterns, log parameters, extra payloads and span data. Admin browser/server/edge use one shared privacy helper. Sixteen hook tests pass without sending any telemetry. No actual leaked production event was observed or inspected. |
| Medium | Birthday validation accepted impossible dates such as February 30. Profile completion trusted a cached adult age even alongside a future birth date. | Calendar round-trip validation and one birthday validator for completion. Leap years, the 18/100 age limits, malformed dates, and valid legacy age-only profiles are tested. This is a client validation fix, not proof of a database age-policy bypass. |
| Medium | Finite but impossible latitude/longitude values counted as a complete location. | Completion enforces latitude -90..90 and longitude -180..180, preserving valid zero coordinates. Birthday/completion/location checks contain sixteen cases in total. No real user coordinates were edited. |

The new suites contain 49 cases. Before the fixes, 37 cases failed against the original source. All 49 pass after the fixes. Cases include positive controls; these counts are not counts of distinct security vulnerabilities.

## Verification

- PASS: 12 explicitly selected local stages. Evidence: `tmp/master-scan/2026-09-11T14-05-31-856Z-5280ff19/summary.md` and `results.json`.
- PASS: app TypeScript and lint (`pnpm rork:check`).
- PASS: admin TypeScript (`pnpm --filter @kurdlove/web exec tsc --noEmit`).
- PASS: existing account-isolation, auth-recovery classification, profile-media, social-profile, network-boundary, monitoring-contract and English/Sorani coverage checks in the selected run.
- PASS: ordinary Expo web export (`pnpm rork:web:smoke`), without demo access or test authentication. Two JavaScript bundles, four icon fonts. No upload or deployment.
- PASS: admin optimized build (`pnpm web:build`), including type/lint checks and all 11 generated pages. Sentry source-map upload disabled for this local build.
- PASS: app-build artifact pattern scan, including expected staging project isolation. No known secret values were available to compare; this remains a pattern-based check, not proof against all possible secrets.
- PASS: source secret scan (535 files, including secret-pattern checks on two Git-ignored temporary files) and its policy tests. The in-memory session fixture is narrowly allowlisted for auth-storage access, not excluded from secret detection.
- PASS: `git diff --check` for the changed sources and report files.
- The first runner attempt could not spawn its child processes in the sandbox. It is an ERROR report, not product evidence. The explicitly scoped retry completed successfully.

The four new behavior suites are permanent local stages: `api_session_races`, `profile_validation_behavior`, `monitoring_privacy_behavior`, and `data_export_session_behavior`. The runner now has 98 stages, 64 of them local defaults. Only the 12 selected stages above were rerun here; other stages are not counted as newly passing.

## Privacy follow-up

Both implementation tasks below were completed locally in the subsequent [native privacy hardening round](kurdlove-native-privacy-hardening-2026-09-11.md). The descriptions below retain the original finding and planned verification. They are not current claims that the plaintext adapter or unbounded cache policy is still in use. Physical-device acceptance remains open; no release was deployed.

### Native export cache lifetime

Original finding: `rork-2026-main/expo/lib/api/dataExport.ts` wrote the private export to the app cache without explicit retention/cleanup after a successful or cancelled native share. Unique filenames prevented overwriting but did not remove old files. This was app-private cache, not evidence of a public download URL or access by another account through the server.

Next steps:

1. Define a bounded retention policy for app-created temporary exports and a narrowly scoped filename/directory inventory, including the previous date-only filenames.
2. Add cleanup on safe lifecycle points, tracking exports still being shared. Never delete the user's saved copy or unrelated cache files.
3. Verify share cancellation, Save to Files, slow receiving apps, interrupted sharing, restart and account change on both iOS and Android. Deleting the file immediately after selecting a target can race the receiving app, so a bare `finally { delete }` is not sufficient proof.
4. Add cleanup tests with actual platform lifecycle verification. Development can continue locally; physical-device behavior is not established by mocked file APIs.

### Native Supabase session persistence

Original finding: `rork-2026-main/expo/lib/supabase/client.ts` passed AsyncStorage directly to Supabase auth. The separate API token helper used SecureStore where available; that did not encrypt the Supabase session persisted by its own adapter. No session values were read during this audit, and no cross-app extraction was attempted.

Next steps:

1. Review a native encrypted persistence adapter compatible with Supabase session sizes and web persistence, including interrupted legacy migration and storage failures.
2. Test refresh tokens, sign-out, reinstall/backup behavior, concurrent refresh and account switching without silently downgrading to plaintext storage.
3. Validate on iOS/Android before replacing the live auth adapter. This is a local engineering/hardening task, not a need to create another admin or disable MFA.

## Other boundaries

- Monitoring redaction is defense in depth for tested fields and patterns, not a proof that arbitrary free text can never contain personal information. Future custom telemetry fields need review. No provider-side ingestion or historical event purge was performed.
- The profile/API/admin code still has other date calculations. Cross-time-zone consistency outside the shared birthday/completion path has not been exhaustively tested in this round.
- The earlier production migration/function parity findings, real-device QA, payment/push delivery, backup restoration, human Sorani review and authenticated admin workflow checks remain separate release gates. Their September 10 status was not re-read here.
- No temporary admin may be created. Future authenticated admin checks must use the owner's existing account and approved read-only actions. Fixture results are not live authorization proof.
- No new visual layout changes were made in this audit. Earlier browser screenshots do not prove every dialog, accessibility state or physical-device behavior.

Conclusion: additional overlooked defects were found and fixed, but this is not a claim that the whole product is finished or publication-ready.

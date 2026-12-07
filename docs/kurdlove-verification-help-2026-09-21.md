# Package 48: help for unproven legacy verification

Date: 2026-09-21. Focused local verification, not release approval.

## Change

- A valid legacy journal whose origin cannot be positively confirmed now produces an explicit help state instead of only a generic retry error.
- The journal is preserved. No replacement request ID, new selfie upload, automatic deletion, migration or support submission occurs.
- The screen offers Contact support and a fresh check. Both actions are account-bound. The existing help form requires the user to write and submit their request; private media and recovery IDs are not passed through navigation.
- Picker and submission stay disabled while help is needed, including when a photo was already selected.
- A later successful check can resume the original identity. Offline/provider failures remain errors, not evidence of missing ownership. Changed journals, malformed data, account changes and retirement do not become a help success response.
- English and Sorani copy use the existing localization system. New help/retry targets are at least 48 logical pixels high.

## Evidence

- `node scripts/verification-project-recovery-check.cjs`: 64 passed, including 11 added cases.
- `node scripts/verification-recovery-behavior-check.cjs`: 53 passed, including 3 added rendered-control states and stale-action checks.
- `node scripts/verification-account-deletion-check.cjs`: 45 passed.
- Total focused behavior checks: 162 passed. These use actual source with isolated storage/transport fixtures.
- `node scripts/verification-recovery-visual-check.cjs`: 8 combinations passed (320/390 widths, English/Sorani, light/dark), plus busy/hidden checks. Actual render function, styles, localized controls and font; query/router state is mocked. No network requests or page errors. Screenshots and results: `.tmp/verification-recovery-ui/`.
- TypeScript, lint, media-upload integrity, dynamic translations, active translation classification and 12 Sorani font contracts passed.
- Full active translation coverage passed: 3,113 visible sources, zero missing. Initial inventory attempts encountered Windows file-write errors; a later complete rerun succeeded without changing the generator or weakening the checks.
- Local web/iOS/Android JavaScript exports passed in `tmp/verification-help-final`. These are not signed native binaries, store submissions or physical-device tests. The existing missing Sentry organization/project warning remains open.
- No fresh full master scan or authenticated route matrix in this package. Package 47 full-scan evidence is historical, not a claim about this package.

## Still Open

1. Visible, account-safe status for incomplete deletion cleanup and its retry outcome.
2. Authorized administrative reconciliation for unproven legacy records. This package supplies a support path, not an automated backend repair or permission to discard private data.
3. Explicit recovery for malformed local journals and total device-storage failure; coordination across runtimes/devices.
4. Existing verification trust tiles still abbreviate their values on narrow screens; review in the planned UI-polish pass.
5. Shared final-media ownership/retention, staging security and end-to-end support handling, native Sorani review, and physical iPhone/Android acceptance remain in the broader plan.

No backend/provider configuration changed, no live user mutation, no commit/push and nothing published.

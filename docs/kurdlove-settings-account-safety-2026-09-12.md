# Settings account safety: first implementation package

Date: 2026-09-12. Scope: local frontend and regression tooling only.

This implements the first bounded part of package A in the [remaining-work plan](../PLAN.md#execution). It is not completion of R01-R16, native acceptance, or publication approval. The approved Dating visual redesign has not been implemented in this package.

## Confirmed baseline

Before editing, the three isolated probes reproduced a late account-deletion response logging out the replacement account, plus four stale verification callback writes and three stale photo-privacy callback writes. No production accounts were involved.

The runtime scanner also classified `apps/web/.tmp/rudaw-font-next/types/validator.ts` as shipped source and rejected ten generated TypeScript suppression comments.

## Implemented

1. Account deletion now requires the initiating user ID and a current-screen account guard. Supabase session capture detects account switches, sign-out and A -> B -> A transitions; the deletion request pins that session's credential. The legacy API branch verifies the expected user and pins its request credential too.
2. Late deletion results stop before native-purchase disconnect, logout, cache clearing or navigation when the initiating scope has expired. Native-purchase cleanup rechecks its queued operation and SDK identity. API token cleanup checks the token revision both before clearing and after asynchronous persistence.
3. Verification, photo-privacy and deletion mutations carry their initiating account as mutation variables. Success, error, rollback and settled callbacks cannot apply to a different rendered account. A discarded deletion result cannot clear the UI even before React adopts the replacement account.
4. The photo-privacy RPC pins its credential. Its read checks the expected user before selecting account-scoped rows. Photo-privacy failure restores the originating action's prior value rather than a later render's value.
5. Selfie selection ignores a result returned after account change. Account changes clear selfie/support drafts, support topic, action-pending flags and photo-privacy selection. Old verification/privacy mutations no longer disable the new account's controls.
6. Support requests check the expected reporter in the active Supabase branch; late support and export completion cannot clear another account's draft or show its success notice. Native deletion confirmations expire when the account changes. Local verification/deletion review callbacks also check their originating account.
7. The runtime scanner excludes only the known root `apps/web/.tmp` output tree. Regression fixtures still reject suppression comments in active app/admin source and nested source directories named `.tmp`.
8. The network policy allows credential pinning only in the two additional API adapters. Regression fixtures verify that direct `fetch` remains forbidden in both files. No RLS, MFA, backend function, role, database or provider setting was changed.

## Verification

- `pnpm active-app:settings-account-check`: 26 settings/deletion cases, 18 API-session cases, and scanner/network policy fixtures pass. This command is included in `active-app:auth-session-check`, hence the existing `app:check` CI path.
- `node scripts/membership-account-safety-check.cjs`: 26 cases pass, including the two new deletion cleanup cases.
- Final `node scripts/master-scan-runner.cjs`: **73 PASS, zero failures; 34 other stages not selected**. Evidence: `tmp/master-scan/2026-09-12T20-30-37-595Z-d6aa26bf/results.json`. This includes TypeScript/Expo lint and the source/artifact policy checks. Earlier in-progress runs are retained as failed history, not used as release evidence.
- Fresh normal Expo web export passes with `EXPO_PUBLIC_REQUIRE_AUTH=true`, demo/E2E access false, and Sentry upload disabled. Final entry bundle: `entry-f8b95d45c56bcf69cdb0a7d2044aa344.js`, SHA-256 `2E6DC4790E8985902657F6B6946BE2F9136CBC2F6C4BE6F486D0201709A18082`. The final token-identity cleanup guard is verified present in the bundle. No signed native binary was built in this package.
- `git diff --check` passes; Windows line-ending normalization notices are not whitespace errors.
- All behavior cases use real source functions with isolated dependency fixtures. They do not use real accounts, payments, network requests or Supabase writes.
- No new visual before/after comparison is claimed: this package changes behavior, not the approved visual design.

## Still open

- R01 remains **partially implemented**. Restart/deactivation, ordinary logout and complete authentication-transition coordination need a separate pass. In particular, this package guards entry into SDK sign-out; it does not serialize a new login against the SDK's own asynchronous sign-out internals. Shared storage and separate browser/device runtimes are not covered by a React account guard.
- R02 remains open: selfie upload, verification-row creation and profile update still need a defined retry/idempotency and partial-failure contract. Guarding UI callbacks is not a transaction or orphan-media cleanup fix.
- R08 remains open: unsaved edits, Android Back, iOS back gestures and drafts across all creation/editing routes.
- R13's scanner defect is fixed locally; old-file/import/deploy-reference and font-license cleanup remains separate.
- Existing Sentry organization/project configuration warning, signed-device tests, provider checks, production parity and the remaining language/UI/admin work are not resolved by these tests.

No commit, push, deployment, publication, real account deletion or admin-account change was performed.

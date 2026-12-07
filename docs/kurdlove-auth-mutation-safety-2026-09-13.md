# KurdLove: account-bound logout and auth transitions

Date: 2026-09-13. Fourth bounded implementation package of the remaining-work plan.

## Scope

Active Expo client only, plus local tests and documentation. No database, RLS,
Edge Function, admin, MFA, provider configuration, real account/password mutation,
deployment, commit or push was performed. Existing unrelated work is preserved.

## Implemented

- App-initiated Supabase session writes share a FIFO queue in this JavaScript
  runtime. This includes password/provider login, signup, code exchange, recovery,
  metadata/password updates and logout. Failed work does not poison the queue.
- Ordinary logout captures the initiating account before purchase cleanup. It
  checks the account again before the SDK logout and conditionally clears only
  the matching API credential. The existing global logout scope is preserved.
- Rejected-login cleanup is account-bound and local in scope. A delayed error
  from a previous login cannot clear a replacement account's session.
- Email, Google and Apple finalization use a pinned account client for profile
  and consent requests. SDK metadata updates use the queued, account-checked
  adapter. Session, profile and consent identity are checked before returning.
  Apple web code exchange returns the session from that exchange, rather than
  re-reading a possibly replaced session. Two new cases reproduced the defect
  before this last correction; they and a matching-account success case now pass.
- Ordinary auth-user reads no longer perform implicit logout. Access restoration
  owns rejected-session handling, invalidates older attempts immediately on auth
  events, waits for queued mutations and guards continuations after unmount.
  A null session read is rechecked and never triggers a blind SDK sign-out.
- Legal consent fails closed on a missing/malformed status response. The consent
  form resets with account identity, prevents double submit and only completes
  for the account whose consent was saved.
- Recovery links return the exchanged account ID instead of a bare boolean.
  Password update and subsequent logout remain bound to that recovery account.
- Settings logout prevents duplicate confirmation work, handles failure without
  success-only navigation and does not touch live auth in local UI fixtures.
  The new user-facing errors have Sorani translations.
- The older profile-provider caller no longer performs writes inside a React
  state updater. It validates current identity/cache/revision before applying a
  result or rollback. Onboarding save passes the expected account, prevents
  duplicate saves and guards progress, cache, draft cleanup and navigation.

## Verification

- `node scripts/auth-mutation-safety-check.cjs`: **57/57 PASS**. Real source
  functions with in-memory SDK/auth/network fixtures; no external requests.
  Covers delayed SDK logout, queue ordering/failure, A -> B and A -> B -> A,
  purchase cleanup, email/provider registration/login, consent, recovery,
  restoration, unmount, logout UI callbacks and older profile save callbacks.
- Existing deletion/settings probes: **26/26 PASS**; profile safety: **52/52
  PASS**; account-isolation and notification-boundary behavior checks pass.
- TypeScript/lint, provider/recovery, implementation/network and Sorani checks
  pass. Catalog coverage is not a substitute for human Sorani proofreading.
- Browser: **81/81** English local-fixture scenarios at 390 x 844; **6/6**
  selected Sorani scenarios at 360 x 740; **3/3** selected English desktop
  scenarios at 1366 x 900. Total: **90 passing scenario runs**. The Sorani
  discard-dialog screenshot was inspected, with no observed clipping/overlap.
  These fixture runs preceded the final Apple exchange correction, which has
  separate isolated regression coverage and is included in the final normal build.
- Fresh normal web export passes with demo/E2E access disabled and auth required.
  Final entry: `entry-be9a9f0760281c83d85ca2b60a7a3325.js`.
  SHA-256: `BD83D578229BE425E80B1CF5B1D2773C9E102C419F35EA1692CBCC49C7575214`.
- All **71/71 signed-out routes** pass on that final normal build, with no
  recorded page exceptions or document-width overflow.
- Final default local master scan: **76/76 PASS**, with **34 other stages
  unrun** by this runner. Browser checks were executed separately as listed above.
  Evidence: `tmp/master-scan/2026-09-12T23-35-58-313Z-b1a74ba8/results.json`.
  This run includes the final Apple correction and the 57-case regression suite.

Browser fixtures use local data. They do not prove signed-in provider behavior,
native SDK execution, RLS enforcement or delivery on a physical phone. The
installed SDK source was inspected to identify the sign-in/sign-out race;
the new regression SDK is a controlled model of that interleaving, not the
actual SDK running against a live account.

## Still Open

- R01 is partial. This queue covers app-initiated calls in one runtime, not
  multiple tabs/devices or every SDK-internal automatic refresh/URL flow.
  Native/React scheduling, interrupted auth and full live-account transitions
  still need dedicated acceptance. No cross-runtime guarantee is claimed.
- The legacy API authentication start flows, concurrent multi-field saves from
  different screens/devices and atomic server writes remain separate audits.
  Profile/onboarding writes are still multi-step, not a server transaction.
- Offline server-side push/session revocation, backend/staging parity and
  provider acceptance remain open. Sentry organization/project configuration
  still warns during export.
- R08 remains next: apply unsaved-draft/back protection to the other creation
  forms, then continue the remaining mobile/RTL/design packages. The approved
  Dating design has not been implemented by this auth package.

## Local Preview

Existing Expo web server: `http://127.0.0.1:8098/welcome` (PC-local only).
No new Expo update or public release was sent.

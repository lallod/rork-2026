# Auth Session Recovery Report

Verified: 2026-08-02

## Scope

The active Expo app now has one session-restore path for startup, Supabase token refresh, cross-tab auth events, explicit sign-out, revoked sessions, and temporary connectivity failures. The change protects authenticated routing and account-scoped React Query data. Physical iOS and Android process suspension, keychain behavior, and long-offline refresh timing still require final device proof.

## Recovery Contract

- Startup verifies the stored Supabase session and launch profile before granting access.
- Supabase `SIGNED_OUT` immediately returns the access state to member/signed-out and clears all React Query data.
- `SIGNED_IN`, `TOKEN_REFRESHED`, `USER_UPDATED`, and `PASSWORD_RECOVERY` events schedule a fresh verified restore without doing asynchronous work inside the Auth callback.
- Restore attempts carry an increasing identity so a late network response cannot overwrite a newer sign-out or login.
- A missing, expired, unavailable, or revoked session clears both the compatibility token and local Supabase session.
- HTTP 401, invalid/reused/missing refresh tokens, missing sessions, bad JWTs, expired JWTs, and unavailable accounts are treated as signed out.
- Network failures, timeouts, rate limits, and temporary server errors remain retryable and do not impersonate a real logout.
- Offline startup shows a dedicated retry state instead of redirecting the user to registration.
- Background token refresh does not replace the active app with a loading screen.
- Explicit logout, account deletion, API 401, and Supabase Auth events converge on the same cache-safe signed-out state.

## Executable Proof

`pnpm active-app:auth-session-check` verifies:

- eight invalid-session error forms become `signed_out`;
- fetch/network, 429, and 500 failures remain `retryable`;
- Auth events map to restore, signed-out, or ignore actions correctly;
- the access context subscribes to Supabase Auth, synchronizes refreshed tokens, prevents stale restore races, and clears account-scoped query data;
- the root layout exposes an accessible retry state for temporary restore failures;
- the disposable live lifecycle retains the global-revocation proof.

The complete `pnpm app:check` release gate also passed after the recovery changes. This included 241 package scripts, 176 static route references, 76 production Supabase functions, the production admin build, Expo TypeScript, and Expo lint.

The full web release smoke then passed 77 of 77 registered route and authenticated interaction scenarios with no skipped cases. The route matrix reported no console errors, page errors, or horizontal overflow.

## Live Supabase Proof

The disposable lifecycle created 14 authenticated accounts. After event contention completed, Supabase Admin Auth globally revoked one attendee's session using its valid access token. A direct refresh request with the attendee's previous refresh token was rejected. The remaining lifecycle passed unchanged.

Independent post-run scans reported:

- lifecycle auth users: 0
- lifecycle profiles: 0
- lifecycle Storage objects: 0
- Storage objects without Auth owners: 0
- duplicate direct conversations: 0
- duplicate active matches: 0
- over-capacity events: 0

## Remaining Native Proof

Final physical-device QA should leave the app backgrounded beyond access-token expiry, revoke the account from another device, switch between offline and online states, restart the process, and confirm Keychain/Keystore cleanup on both iOS and Android. The app and backend contracts needed for those scenarios are now implemented and automated where the desktop environment can prove them.

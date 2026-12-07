# Native Auth And Password Recovery Report

Verified: 2026-08-02

## Findings Fixed

1. Google sign-in existed on iOS while native Apple sign-in was absent. Apple App Review Guideline 4.8 requires an equivalent privacy-preserving login option when third-party login is used for a primary account unless an exemption applies.
2. Password recovery accepted any already-stored Supabase session when a recovery URL contained no exchange code or token pair. The recovery screen also allowed password submission without retaining a verified-link state.
3. Versioned legal consent distinguished email and Google registration but had no auditable Apple-registration source.

## Implementation

- Added Expo's native `expo-apple-authentication` module, config plugin, and `ios.usesAppleSignIn` capability.
- The Apple button uses Apple's native system component and renders only when `AppleAuthentication.isAvailableAsync()` succeeds.
- Every attempt creates a random nonce, sends its SHA-256 hash to Apple, and sends the original nonce with the Apple identity token to Supabase verification.
- First-sign-in Apple names are captured from the native credential and persisted because Apple does not return the full name on later sign-ins.
- Apple profiles pass the same unavailable/synthetic/deleted-account checks and rejected-session cleanup as Google profiles.
- Google and Apple login mode now reject first-time social accounts; profile creation is allowed only from the registration flow after current legal and sensitive-data consent.
- Apple registration requires current core and sensitive-data consent and records `apple_registration` in the immutable consent history.
- Password recovery now requires a successful code exchange or explicit access/refresh token pair from the recovery link. An unrelated stored session is never accepted as proof.
- The password update action remains disabled until the current recovery URL has been verified.

## Live Evidence

- Migration `202608020012_apple_legal_consent_source.sql` is applied. The active target reports 99 local and 99 applied migrations with zero remaining.
- The disposable password-recovery smoke passed initial login, custom-scheme redirect retention, modified-token rejection, recovery-session issuance, password update, old-password rejection, new-password acceptance, and Auth-user cleanup.
- The signed-out browser interaction smoke passed the auth scenario and explicitly confirmed that a manually opened recovery route without verified recovery credentials keeps password submission disabled and shows expiry guidance.
- The full app gate and the 77-scenario browser release smoke pass without page errors, console errors, or responsive-overflow findings.
- Expo TypeScript, lint, and resolved public config pass. The resolved iOS config contains `usesAppleSignIn: true`, bundle ID `com.kurdlove.app`, and the Apple authentication plugin.
- Expo's production dependency audit reports zero vulnerabilities.

## External Boundary

The public Supabase Auth settings currently report email enabled with confirmation required, while Apple and Google providers are disabled. Provider credentials, Apple capability signing, private-email behavior, account linking, first/returning login, real email delivery, and physical iPhone/Android deep-link behavior therefore remain external release tests.

Implementation follows the current official guidance:

- Expo Apple Authentication: https://docs.expo.dev/versions/latest/sdk/apple-authentication/
- Supabase Login with Apple: https://supabase.com/docs/guides/auth/social-login/auth-apple
- Apple App Review Guidelines 4.8: https://developer.apple.com/app-store/review/guidelines/

# Auth abuse hardening runbook

Procedure reference only. Work order, approval boundaries and status are governed by
[PLAN.md](../PLAN.md#execution), tasks A06/B01/H04. This is not a separate execution plan.

Status: public real-user beta. Public signup is approved; invitation codes are disabled.

## Controls already implemented

- EAS preview and production set `EXPO_PUBLIC_REQUIRE_BETA_INVITE=false` and `EXPO_PUBLIC_PUBLIC_SIGNUP_APPROVED=true`.
- New and reset passwords require at least 12 characters in the active Expo app.
- Email-confirmed registrations resume after sign-in and finish profile and legal-consent work idempotently.
- Migration `202608020002` installs `public.hook_restrict_signup_to_pending_beta_invite(jsonb)` and an idempotent invite acceptor.
- The invite-only Before User Created hook is disabled in hosted Auth and `supabase/config.toml`.
- `pnpm supabase:auth-hardening-check` reports database proof separately from hosted-provider proof.

## Hosted Supabase controls for the public beta

1. Open Authentication > Hooks and verify that `public.hook_restrict_signup_to_pending_beta_invite` is not active.
2. Open Authentication > Sign In / Providers and keep email confirmation required.
3. Set the hosted minimum password length to 12 and enable leaked-password protection when the selected Supabase plan supports it.
4. Configure a production sender domain and custom SMTP. Verify SPF, DKIM, DMARC, confirmation, recovery, resend, bounce, and complaint handling.
5. Configure Cloudflare Turnstile or hCaptcha under Bot and Abuse Protection. Native Expo needs a reviewed challenge surface and must pass `captchaToken` to signup, login, and recovery before CAPTCHA is switched on.
6. Review Authentication > Rate Limits. Record the chosen limits for signup confirmation, recovery, OTP, verification, token refresh, and MFA. Test expected `429` handling without exposing whether an email exists.
7. Confirm the redirect allow-list includes `https://kurdlove-beta.pages.dev/auth`, `kurdlove://auth`, and explicitly required local QA URLs. Remove stale origins before store launch.
8. Run `pnpm supabase:auth-hardening-check` and attach its JSON output to the launch decision.

## Current public-beta limitations

Supabase's built-in Free Plan sender currently allows only two authentication emails per hour. Until custom SMTP is configured, recruit testers in small batches and monitor failed confirmations. CAPTCHA remains disabled because the app does not yet provide a provider challenge token; do not enable the hosted switch by itself because that would block registration. Complete custom SMTP and CAPTCHA integration before broad public promotion.

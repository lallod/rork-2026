# Environment And Deployment

Last updated: 2026-06-16

## Local Development

Required local services:

- Node.js
- pnpm
- Postgres 16 for persistent API mode

Primary local URLs:

- API: `http://localhost:4000`
- Active KurdLove app: `http://localhost:8091`

Run from the repo root:

```bash
pnpm install
pnpm api:db:generate
pnpm api:db:push
pnpm api:db:seed
pnpm api:dev
```

In a second terminal:

```bash
pnpm rork:web
```

Legacy KurdLove mobile prototype, retained for reference only:

```bash
pnpm mobile:dev
```

## Required Environment Variables

API:

```text
DATABASE_URL
DIRECT_URL
JWT_SECRET
PORT
CORS_ORIGIN
MEDIA_UPLOAD_DIR
MEDIA_PUBLIC_BASE_URL
MEDIA_UPLOAD_MAX_BYTES
MEDIA_STORAGE_PROVIDER
SUPABASE_URL
SUPABASE_SERVICE_ROLE_KEY
SUPABASE_STORAGE_BUCKET
EXPO_PUSH_DELIVERY_ENABLED
EXPO_PUSH_ACCESS_TOKEN
PUSH_DELIVERY_SECRET
EXPO_ACCESS_TOKEN
ALLOW_PREVIEW_MEMBERSHIP_CHECKOUT
ALLOW_PRODUCTION_DEMO_SEED
```

Mobile:

```text
EXPO_PUBLIC_API_URL
EXPO_PUBLIC_EAS_PROJECT_ID
EXPO_PUBLIC_REQUIRE_AUTH
EXPO_PUBLIC_ALLOW_DEMO_ACCESS
EXPO_PUBLIC_ENABLE_DEMO_TOOLS
EXPO_PUBLIC_ENABLE_E2E_AUTH
```

Active KurdLove app:

```text
EXPO_PUBLIC_AUTH_PROVIDER
EXPO_PUBLIC_SUPABASE_URL
EXPO_PUBLIC_SUPABASE_ANON_KEY
EXPO_PUBLIC_SUPABASE_EMAIL_REDIRECT_URL
EXPO_PUBLIC_PUBLIC_SITE_URL
EXPO_PUBLIC_EAS_PROJECT_ID
EXPO_PUBLIC_REQUIRE_AUTH
EXPO_PUBLIC_PAYMENTS_ENABLED
EXPO_PUBLIC_PAYMENT_PROVIDER
EXPO_PUBLIC_MEMBERSHIP_CHECKOUT_PROVIDER
```

Public legal web surface:

```text
NEXT_PUBLIC_KURDLOVE_PUBLIC_ORIGIN
NEXT_PUBLIC_KURDLOVE_SUPPORT_EMAIL
NEXT_PUBLIC_KURDLOVE_LEGAL_ENTITY
NEXT_PUBLIC_KURDLOVE_LEGAL_COUNTRY
```

Firebase placeholders belong to the legacy prototype. The active launch path uses Supabase auth and does not depend on the legacy Prisma API.

```text
EXPO_PUBLIC_FIREBASE_API_KEY
EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN
EXPO_PUBLIC_FIREBASE_PROJECT_ID
EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET
EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID
EXPO_PUBLIC_FIREBASE_APP_ID
```

## Production Requirements

Before production:

- Replace local `JWT_SECRET` with a long random secret.
- Use a managed production Postgres database.
- For Supabase, use the pooled/transaction connection string for `DATABASE_URL` and the direct connection string for `DIRECT_URL`. Prisma uses `DIRECT_URL` for schema pushes and migrations.
- Set `CORS_ORIGIN` to comma-separated production origins only, for example `https://app.example.com,https://admin.example.com`. Do not include paths, query strings, or trailing route segments.
- If `MEDIA_STORAGE_PROVIDER=local`, set `MEDIA_UPLOAD_DIR` to durable storage mounted for the API process and set `MEDIA_PUBLIC_BASE_URL` to the public API or CDN origin that serves uploaded media.
- If `MEDIA_STORAGE_PROVIDER=supabase`, set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_STORAGE_BUCKET`. `MEDIA_PUBLIC_BASE_URL` is not required for Supabase Storage.
- For synthetic/internal profile photos, set `SYNTHETIC_PHOTO_POOL_BASE_URL` to the deployed public HTTPS `/synthetic-pool` URL, then run `pnpm synthetic:photo-pool:verify-host` before import. Do not point this at localhost, placeholder domains, or the old `profile-photos/synthetic/` storage path.
- Set `MEDIA_UPLOAD_MAX_BYTES` to the largest allowed upload size in bytes. The API rejects values above 10 MB.
- Configure a random `PUSH_DELIVERY_SECRET` of at least 32 characters for internal queue processing. Add `EXPO_PUSH_ACCESS_TOKEN` if the Expo project requires authenticated push requests. Production delivery remains externally gated until native token registration and a scheduled queue invocation are verified.
- Digital Premium/Gold subscriptions use RevenueCat over Apple In-App Purchase and Google Play Billing. Native builds require `EXPO_PUBLIC_PAYMENTS_ENABLED=true`, `EXPO_PUBLIC_PAYMENT_PROVIDER=revenuecat`, platform-specific public RevenueCat SDK keys, the offering ID, the Premium/Gold product IDs, and matching entitlement IDs. Never put a RevenueCat secret API key in an `EXPO_PUBLIC_*` value.
- Configure `REVENUECAT_WEBHOOK_AUTHORIZATION` as a long random full Authorization-header value and `REVENUECAT_WEBHOOK_SIGNING_SECRET` as the RevenueCat HMAC signing secret in Supabase. Set `REVENUECAT_ALLOWED_APP_IDS` to the exact public RevenueCat iOS/Android app IDs and `REVENUECAT_ALLOWED_ENVIRONMENTS` to `SANDBOX` during sandbox verification or `PRODUCTION` for the public endpoint. The Edge Function verifies both the shared header and `X-RevenueCat-Webhook-Signature` over the untouched request body, rejects stale signatures and events outside the app/environment allowlists, then serializes lifecycle updates by original transaction. The webhook, not the client SDK, activates memberships and writes payment/receipt records.
- Admin browser sessions use session storage and end when the tab session is closed. Enroll MFA for every real admin, verify an `aal2` login, then set Supabase Edge Function secret `ADMIN_REQUIRE_MFA=true`. Do not enable this secret before at least one super admin has completed MFA enrollment and a recovery procedure has been tested.
- Set `EXPO_ACCESS_TOKEN` in CI/EAS automation only when Expo CLI needs authenticated account access.
- Keep `ALLOW_PREVIEW_MEMBERSHIP_CHECKOUT=false` and `ALLOW_PRODUCTION_DEMO_SEED=false` in production.
- Keep `EXPO_PUBLIC_REQUIRE_AUTH=true` in EAS preview/production builds.
- Public registration is approved for the final real-user beta: keep `EXPO_PUBLIC_REQUIRE_BETA_INVITE=false` and `EXPO_PUBLIC_PUBLIC_SIGNUP_APPROVED=true` in preview and production. Keep the invite-only Before User Created hook disabled, require email confirmation and legal consent, and retain CAPTCHA/SMTP/rate-limit evidence in the launch checklist.
- Keep `EXPO_PUBLIC_ENABLE_E2E_AUTH=false` in EAS preview/production builds. The active Rork app no longer exposes demo access/tooling env flags.
- Set the frontend production data origin for every EAS preview/production build before release:
  - `EXPO_PUBLIC_API_URL=https://your-api-domain.example` for `apps/mobile`
  - `EXPO_PUBLIC_AUTH_PROVIDER=supabase`, `EXPO_PUBLIC_SUPABASE_URL`, and `EXPO_PUBLIC_SUPABASE_ANON_KEY` for `rork-2026-main/expo`
  API URLs must point to the deployed API origin when that API track is used, not localhost, not the Supabase REST endpoint, and never a Postgres connection string. The active Rork launch path is Supabase-native and does not require `EXPO_PUBLIC_RORK_API_BASE_URL`.
- KurdLove's public legal surface is deployed as a small static Cloudflare Pages site at `https://kurdlove-public.pages.dev`. Run `pnpm public-site:build` for a local artifact or `pnpm public-site:deploy` to publish it. The renderer accepts `NEXT_PUBLIC_KURDLOVE_SUPPORT_EMAIL`, `NEXT_PUBLIC_KURDLOVE_LEGAL_ENTITY`, and `NEXT_PUBLIC_KURDLOVE_LEGAL_COUNTRY`; empty values intentionally keep a visible pre-release warning and must not be accepted for store submission. Keep `EXPO_PUBLIC_PUBLIC_SITE_URL=https://kurdlove-public.pages.dev` in preview and production builds.
- Move all secrets to the deployment provider's secret store.
- Keep `.env` files out of Git.
- Run `pnpm frontend:production-env-check` before native/Rork production builds. It must pass with the production Supabase HTTPS origin for the active Rork app, required auth, and demo/payment preview flags disabled.
- Run `pnpm api:production-preflight` before production checks. It must pass with safe `JWT_SECRET`, valid `CORS_ORIGIN`, `MEDIA_STORAGE_PROVIDER=supabase`, server-side Supabase Storage env, preview checkout disabled, production demo seeding disabled, push delivery disabled until native token registration is ready, and a hidden admin account.
- Run `pnpm production:check` as the active Supabase-native app/admin launch gate.
- Run `pnpm api:supabase:check` while wiring the separate Prisma API track, and `pnpm api:supabase:production-check` only when that API is intended to become a production dependency.
- Run `pnpm production:status` for full monorepo readiness, including the separate Prisma API track.

## Payment Readiness

Stripe/payment is intentionally not wired yet. Before enabling paid services:

- choose Stripe account and region
- add Stripe secret keys to production secrets
- add webhook endpoint and signature secret
- model service-listing plans in the database
- add server-side entitlement checks before charging users

## App Store Readiness

Before iOS/Android release builds:

- configure Expo/EAS account
- keep `docs/app-store-google-play-boundary.md` up to date with the current privacy, safety, account deletion, location, photos, push notification, payment, and user generated content behavior
- configure App Store Connect and Google Play Console apps before production submission
- use only the active production identity from `rork-2026-main/expo`: slug `kurdlove`, scheme `kurdlove`, native id `com.kurdlove.app`
- do not submit or sign the legacy `apps/mobile` prototype
- configure app icons/splash assets
- set EAS secrets for the selected app:
  - `EXPO_PUBLIC_API_URL` for `apps/mobile`
  - `EXPO_PUBLIC_AUTH_PROVIDER=supabase`, `EXPO_PUBLIC_SUPABASE_URL`, and `EXPO_PUBLIC_SUPABASE_ANON_KEY` for `rork-2026-main/expo`
  - `EXPO_PUBLIC_EAS_PROJECT_ID` for push token registration
- configure Apple/Google signing credentials
- run EAS preview builds first from the active app folder:
  - `cd rork-2026-main/expo && eas build --profile preview --platform ios`
  - `cd rork-2026-main/expo && eas build --profile preview --platform android`
- perform manual QA on physical devices

## Verification

Canonical local verification:

```bash
pnpm ci:check
```

This includes:

- production dependency audit
- mobile typecheck
- API build
- Next web build
- Rork typecheck/lint
- mobile web export smoke
- Rork web export smoke
- API smoke
- mobile Expo Doctor
- Rork Expo Doctor

`pnpm api:smoke` can run against an existing local API at `API_BASE_URL`, or auto-start the local Express app when that URL is a localhost origin.

Optional web smoke overrides:

```text
MOBILE_ROUTE_SMOKE_BASE_URL
MOBILE_ROUTE_SMOKE_PORT
MOBILE_INTERACTION_SMOKE_BASE_URL
MOBILE_INTERACTION_SMOKE_PORT
RORK_ROUTE_SMOKE_BASE_URL
RORK_INTERACTION_SMOKE_BASE_URL
```

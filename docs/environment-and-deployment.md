# Environment And Deployment

Last updated: 2026-06-01

## Local Development

Required local services:

- Node.js
- pnpm
- Postgres 16 for persistent API mode

Primary local URLs:

- API: `http://localhost:4000`
- Rork preview: `http://localhost:8091`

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

Separate KurdLove mobile prototype:

```bash
pnpm mobile:dev
```

## Required Environment Variables

API:

```text
DATABASE_URL
JWT_SECRET
PORT
CORS_ORIGIN
MEDIA_UPLOAD_DIR
MEDIA_PUBLIC_BASE_URL
MEDIA_UPLOAD_MAX_BYTES
EXPO_PUSH_DELIVERY_ENABLED
EXPO_PUSH_ACCESS_TOKEN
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

Rork preview:

```text
EXPO_PUBLIC_RORK_API_BASE_URL
EXPO_PUBLIC_EAS_PROJECT_ID
EXPO_PUBLIC_REQUIRE_AUTH
EXPO_PUBLIC_ALLOW_DEMO_ACCESS
EXPO_PUBLIC_ENABLE_DEMO_TOOLS
EXPO_PUBLIC_ENABLE_ADMIN_PREVIEW_UNLOCK
EXPO_PUBLIC_PAYMENTS_ENABLED
EXPO_PUBLIC_PAYMENT_PROVIDER
EXPO_PUBLIC_MEMBERSHIP_CHECKOUT_PROVIDER
```

Firebase placeholders are present for future work, but the current local auth flow uses the local API:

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
- Set `CORS_ORIGIN` to comma-separated production origins only, for example `https://app.example.com,https://admin.example.com`. Do not include paths, query strings, or trailing route segments.
- Set `MEDIA_UPLOAD_DIR` to durable storage mounted for the API process, or replace local upload storage with a real object-storage adapter before production traffic.
- Set `MEDIA_PUBLIC_BASE_URL` to the public API or CDN origin that serves uploaded media.
- Set `MEDIA_UPLOAD_MAX_BYTES` to the largest allowed upload size in bytes. The API rejects values above 10 MB.
- Set `EXPO_PUSH_DELIVERY_ENABLED=true` when Expo push device tokens are registered. Add `EXPO_PUSH_ACCESS_TOKEN` if the Expo project requires authenticated push requests.
- Set `EXPO_ACCESS_TOKEN` in CI/EAS automation only when Expo CLI needs authenticated account access.
- Keep `ALLOW_PREVIEW_MEMBERSHIP_CHECKOUT=false` and `ALLOW_PRODUCTION_DEMO_SEED=false` in production.
- Keep `EXPO_PUBLIC_REQUIRE_AUTH=true` in EAS preview/production builds.
- Keep `EXPO_PUBLIC_ALLOW_DEMO_ACCESS=false`, `EXPO_PUBLIC_ENABLE_DEMO_TOOLS=false`, `EXPO_PUBLIC_ENABLE_E2E_AUTH=false`, and `EXPO_PUBLIC_ENABLE_ADMIN_PREVIEW_UNLOCK=false` in EAS preview/production builds.
- Move all secrets to the deployment provider's secret store.
- Keep `.env` files out of Git.
- Run `pnpm ci:check` before release.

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
- keep production and preview native identifiers separate:
  - `apps/mobile`: slug `kurdlove`, scheme `kurdlove`, native id `com.kurdlove.app`
  - `rork-2026-main/expo`: slug `kurdlove-rork-preview`, scheme `kurdlove-rork-preview`, native id `com.kurdlove.rorkpreview`
- configure app icons/splash assets
- set EAS secrets for the selected app:
  - `EXPO_PUBLIC_API_URL` for `apps/mobile`
  - `EXPO_PUBLIC_RORK_API_BASE_URL` for `rork-2026-main/expo`
  - `EXPO_PUBLIC_EAS_PROJECT_ID` for push token registration
- configure Apple/Google signing credentials
- run EAS preview builds first from the selected app folder:
  - `cd apps/mobile && eas build --profile preview --platform ios`
  - `cd apps/mobile && eas build --profile preview --platform android`
  - optional Rork preview/prototype builds:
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

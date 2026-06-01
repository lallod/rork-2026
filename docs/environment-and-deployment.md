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
MEDIA_PUBLIC_BASE_URL
```

Mobile:

```text
EXPO_PUBLIC_API_URL
```

Rork preview:

```text
EXPO_PUBLIC_RORK_API_BASE_URL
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
- Set `CORS_ORIGIN` to the real production web/native callback origins.
- Set `MEDIA_PUBLIC_BASE_URL` to the public API or CDN origin that serves uploaded media.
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
- configure bundle identifiers/package names
- configure app icons/splash assets
- configure Apple/Google signing credentials
- run EAS preview builds first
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
- API smoke
- mobile Expo Doctor
- Rork Expo Doctor

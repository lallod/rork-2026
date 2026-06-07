# Technical Readiness

Last verified: 2026-06-07

## Active App

The active app is the KurdLove monorepo:

- `apps/mobile`: Expo mobile app
- `apps/api`: Express API with Prisma and Postgres support
- `apps/web`: supporting Next web app
- `packages/shared`: shared types/data
- `rork-2026-main/expo`: Rork Expo preview/prototype

`kurdmatch2025` is a separate legacy app. It builds, but it still contains older product direction and should only be migrated intentionally.

## Local Services

- API: `http://localhost:4000`
- Rork preview: `http://localhost:8091`
- Port `8090` is not used because it can be occupied by other Windows software.

## Database

The API supports two modes:

- Postgres persistence through `DATABASE_URL`
- demo fallback when the database is not reachable

Current local status:

- `docker` is not available in this Windows shell.
- `psql` is not available in this Windows shell.
- `localhost:5432` is not accepting TCP connections.
- `pnpm api:smoke` passes by using the API demo-store fallback.
- Real Prisma `db:push` and `db:seed` still require a running Postgres instance or a reachable hosted `DATABASE_URL`.

When Postgres is available, verify persistence with:

- Prisma generate
- Prisma db push
- seed script
- API smoke test
- `/api/health` returning database reachable

## Verification Commands

Run from the repo root:

```bash
pnpm ready
```

This command validates:

- mobile TypeScript
- API TypeScript build
- Next web build
- Rork TypeScript and lint
- Expo web export
- API smoke test with auth token

Legacy app checks:

```bash
cd kurdmatch2025
npm run build
npm audit --omit=dev --audit-level=high
pnpm --dir mobile typecheck
```

## Known External Requirements

These cannot be completed fully without external accounts/secrets:

- production database hosting
- production `JWT_SECRET`
- app store signing credentials
- EAS/Expo account setup
- Stripe/payment keys
- Firebase/Supabase production keys if those services are reintroduced
- GitHub push if the local machine is not authenticated

## Payment / Membership Status

Membership UI and membership API endpoints are present, but real payment collection is intentionally disabled.

- Production API blocks `/api/membership/checkout` and `/api/membership/restore` with `503` until a real provider is connected.
- Rork live production UI disables paid activation when `EXPO_PUBLIC_PAYMENTS_ENABLED=true` is not paired with a supported provider.
- No Stripe or app-store billing provider is currently enabled in runtime code.

Before paid memberships or paid service listings go live:

- choose Stripe Checkout, Apple/Google in-app purchases, or a documented hybrid
- add provider SDK/API integration server-side
- add webhook validation and entitlement updates
- add production secrets in the deployment provider and EAS
- run payment-specific smoke tests against test-mode provider accounts

## Native Build Status

Both active Expo apps now include EAS build profiles:

- `apps/mobile/eas.json`
- `rork-2026-main/expo/eas.json`

Native identifiers are intentionally separated so the Rork preview/prototype cannot collide with the production mobile app:

- `apps/mobile`: slug `kurdlove`, scheme `kurdlove`, native id `com.kurdlove.app`
- `rork-2026-main/expo`: slug `kurdlove-rork-preview`, scheme `kurdlove-rork-preview`, native id `com.kurdlove.rorkpreview`

Native release still requires external account work:

- create/link the Expo/EAS project
- set `EXPO_PUBLIC_EAS_PROJECT_ID`
- set production API URL env values for the selected app
- configure Apple/Google signing credentials
- run preview builds on real devices before production submission

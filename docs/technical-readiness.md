# Technical Readiness

Last verified: 2026-05-09

## Active App

The active app is the Hevra monorepo:

- `apps/mobile`: Expo mobile app
- `apps/api`: Express API with Prisma and Postgres support
- `apps/web`: supporting Next web app
- `packages/shared`: shared types/data
- `rork-2026-main/expo`: Rork Expo preview/prototype

`kurdmatch2025` is a separate legacy app. It builds, but it still contains older dating/groups/product direction and should only be migrated intentionally.

## Local Services

- API: `http://localhost:4000`
- Rork preview: `http://localhost:8091`
- Port `8090` is not used because it can be occupied by other Windows software.

## Database

The API supports two modes:

- Postgres persistence through `DATABASE_URL`
- demo fallback when the database is not reachable

Local Postgres was verified with:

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


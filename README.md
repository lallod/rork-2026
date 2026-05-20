# KurdLove Mobile App

KurdLove is the new product direction for this repository: a Kurdish community app focused on people, events, services, and community help in a local, language-aware mobile experience.

## Product direction

KurdLove is being shaped around these core principles:

- community-first
- local-first
- language-first
- premium-first
- trust-first

The core MVP navigation target is:

- Home
- Ask
- Services
- Events
- People
- Profile

## Current technical state

The repository currently runs on:

- Expo + React Native + TypeScript
- Expo Router
- React Query
- Zustand
- local API auth with bearer tokens
- Prisma-backed API with Postgres persistence and demo fallback
- Rork Expo prototype preview on port 8091
- legacy KurdMatch web/mobile code kept separately under `kurdmatch2025/`

Important: the active KurdLove app lives in `apps/` plus the Rork preview in `rork-2026-main/expo/`. The older `kurdmatch2025/` project is a separate legacy app and should not be treated as the primary implementation target unless it is intentionally migrated.

## Repo layout

```text
apps/mobile/   Expo mobile app and UI
apps/api/      Prisma and API scaffold
apps/web/      Supporting web app scaffold
packages/shared/
docs/
```

## Immediate product migration focus

We are moving from:

- Dating
- legacy directory features
- generic feed-first MVP

To:

- Ask
- Services
- Events
- People
- stronger Profile and onboarding

See the implementation blueprint here:

- [docs/kurdlove-product-blueprint.md](/C:/Users/Lallo/Desktop/codex/1/docs/kurdlove-product-blueprint.md)
- [docs/kurdlove-v2-design-blueprint.md](/C:/Users/Lallo/Desktop/codex/1/docs/kurdlove-v2-design-blueprint.md)
- [docs/kurdlove-demo-release-notes.md](/C:/Users/Lallo/Desktop/codex/1/docs/kurdlove-demo-release-notes.md)
- [docs/kurdlove-demo-qa-checklist.md](/C:/Users/Lallo/Desktop/codex/1/docs/kurdlove-demo-qa-checklist.md)

## How to run

From the repo root:

```bash
pnpm install
pnpm api:dev
```

In a second terminal:

```bash
pnpm dev
```

This starts the Rork/KurdLove Expo web app. You can also run it explicitly:

```bash
pnpm rork:web
```

Open:

```text
http://localhost:8091
```

The API runs on:

```text
http://localhost:4000
```

Optional local Postgres setup:

```bash
docker compose up -d postgres
pnpm api:db:generate
pnpm api:db:push
pnpm api:db:seed
```

If Postgres is not running, the API stays usable through its demo-store fallback. Check `/api/health` for `databaseConfigured` and `databaseReachable`.

Run the full local readiness check from the repo root:

```bash
pnpm ready
```

This runs:

- mobile TypeScript check
- API TypeScript build
- Next web build
- Rork TypeScript and lint
- Expo web export smoke
- API smoke test against the configured API/database

Run only a non-interactive mobile web smoke test:

```bash
pnpm web:smoke
```

Or run the separate KurdLove mobile prototype only:

```bash
pnpm mobile:dev
```

For native preview of the active Rork/KurdLove app:

```bash
pnpm android
pnpm ios
```

## Local demo credentials

The seeded local API includes:

```text
email: demo@kurdlove.app
password: password123
```

## Legacy KurdMatch checks

The `kurdmatch2025/` folder is a separate older app with its own package manager setup.

```bash
cd kurdmatch2025
npm install
npm run build
npm audit --omit=dev --audit-level=high
pnpm --dir mobile typecheck
```

## Recommended next implementation steps

1. Use [docs/kurdlove-v2-design-blueprint.md](/C:/Users/Lallo/Desktop/codex/1/docs/kurdlove-v2-design-blueprint.md) to guide the next full visual/product redesign.
2. Run manual beta QA across launcher, onboarding, Home, Ask, Services, Events, People, Profile, Settings, Saved, Search, and Notifications.
3. Use `pnpm web:smoke` plus mobile typecheck/API build before external demos.
4. Fix only concrete bugs and regressions found in signoff.
5. Align Prisma models with KurdLove domain entities when moving beyond demo persistence.
6. Add localization files for Sorani, Kurmanji, Norwegian, Swedish, and English.

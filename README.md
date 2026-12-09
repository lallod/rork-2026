# KurdLove

## Shared source and existing Rork connection

The active connected repository is [lallod/rork-2026](https://github.com/lallod/rork-2026),
branch `main`, used by the original Rork Expo project. The complete source snapshot
in [lallod/kurdlove-shared](https://github.com/lallod/kurdlove-shared) is retained separately.
The owner selected updating the existing connection on 7 December 2026. See
`PLAN.md` for the actual transfer and synchronization status; a connected badge
alone does not prove full two-way file-change verification.

The tracked mobile app lives in `kurdlove-app/`, the top-level folder selected by
`rork.json`. Existing commands and evidence still use `rork-2026-main/expo` through
a generated local compatibility link. Run `node scripts/rork-app-path.cjs` after
checkout (also run automatically by root `pnpm install`). This uses a junction on
Windows and a relative symlink on Linux/macOS; it never copies the app or replaces
real files at the old path. If an older checkout has local files there, preserve
and migrate them explicitly first. Keep native modules, application identity and
existing backend identities. `rork.json`
describes the app root. Continue the existing Expo project; a native Swift/Kotlin
rebuild requires a separate product decision.

`PLAN.md` is the only task/status authority. Hand off one existing task ID and
source commit at a time. Codex uses `codex/` branches. Only one writer is active;
Rork automatically syncs its changes to the connected `main` branch. The latest
Free-account probe confirmed GitHub-to-Rork file transfer, while an actual file
change from Rork remains unverified and depends on the available Free quota.

Old source and design files remain recoverable through the existing Git history
and the named recovery tag recorded in the transfer evidence. The current tree
contains the reviewed app, admin, Supabase, shared packages, supporting services,
tools, design references and verification summaries.

The complete local verification archive, private admin screenshots, environment
secrets, signing credentials and generated build/cache files are not Git content.
The transfer record in `docs/verification/c01-github-shared-2026-12-07/completion.json`
identifies the three original private artifacts required by existing plan checks.
A fresh clone needs those artifacts through the private evidence channel before
`pnpm plan:check` can pass; never replace them with placeholders.

GitHub Actions remain disabled in `kurdlove-shared`. The existing `rork-2026`
workflow settings are retained. Source-transfer and status commits use `[skip ci]`.
Rork can automatically commit even after a read-only prompt, so control CI usage
before further Rork agent turns. This transfer does not publish the app, replace
runtime testing, or establish release readiness.

KurdLove is a Kurdish dating and community application with dating, messaging, posts, stories, questions, events, services, safety tools, notifications, memberships, and web administration.

For rollback to a commit with the old physical app folder, first run
`node scripts/rork-app-path.cjs --remove` while still on this version. It removes
only the verified compatibility link and preserves the real app. Historical
evidence paths remain unchanged.

## Active release path

Only these components form the current public-release product:

```text
kurdlove-app/          Expo and React Native app (single tracked source)
apps/web/              Web admin dashboard
supabase/              Database, storage policies, functions, and migrations
packages/shared/       Shared contracts used by the active surfaces
```

Production uses Supabase project `eauapgyhgzzasibwfxpp`; preview/staging uses `jajzwkfwuoxkvisvznet`. The local app currently targets staging. App and admin builds must use the explicitly selected environment, not assume that every local configuration is production. Frontend builds must never contain a database password or Supabase service-role key.

## Legacy tracks

These components are retained for reference and are not part of the current release gate:

```text
apps/mobile/           Earlier Expo prototype
apps/api/              Earlier Prisma and Postgres API track
kurdmatch2025/         Older KurdMatch product
our-love-story/        Older local reference project, when present
sharakam-platform/     Older local reference project, when present
```

Do not deploy, seed, or connect these tracks to production unless a separate migration decision explicitly reactivates them. Their checks remain available through `pnpm ci:legacy-check` but do not decide whether the active KurdLove app can be released.

## Run locally

Install the workspace dependencies and the active app's separate npm dependencies, then start the active app:

```powershell
pnpm install
npm --prefix rork-2026-main/expo ci
pnpm dev
```

The Expo web preview opens at `http://localhost:8091`. Start the admin separately:

```powershell
pnpm admin:dev
```

The admin opens at `http://127.0.0.1:3000/admin`.

## Release checks

Run the same source-level gate used by GitHub:

```powershell
pnpm release:ci
```

This verifies the active Expo app, web admin, Supabase contracts, registered routes, the signed-out production boundary, all isolated authenticated browser interactions, build output, production-safe configuration, secrets rules, and release housekeeping. It does not replace physical iPhone/Android tests or provider tests for email, payments, and push delivery.

Checks that use the live Supabase project are intentionally separate because they require private credentials and create disposable data:

```powershell
pnpm supabase:target:auth-smoke
pnpm supabase:target:full-lifecycle-smoke
pnpm supabase:target:admin-edge-smoke
```

Use [PLAN.md](PLAN.md) as the only execution plan and status register. Its scope is locked; status and evidence can be updated without creating another plan. Older reports and operational runbooks are evidence/procedures only. Run `pnpm plan:check` to verify the plan lock and references, not product readiness.

The [September 10 polish scan](docs/kurdlove-final-polish-scan-2026-09-10.md) records local verification, duplicate-file decisions and remaining external gates. Run `node scripts/repository-file-audit.cjs` for an exact-byte duplicate inventory; it never deletes files automatically. Separate platform icons and framework entry points can intentionally have identical contents.

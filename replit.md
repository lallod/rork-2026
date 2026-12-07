# Replit API deployment

This Replit configuration deploys the KurdLove API, not the Expo preview app.

## What the Run button does

`.replit` runs:

```bash
bash /home/runner/workspace/scripts/replit-api-start.sh
```

The script:

1. Enables Corepack.
2. Installs dependencies with `pnpm install --frozen-lockfile`.
3. Builds `@kurdlove/api`.
4. Starts `node dist/index.js`.

The API listens on `PORT`, defaulting to `4000`.

## Required Replit Secrets

Set these in Replit Secrets before deploying:

```env
DATABASE_URL="postgresql://postgres.wufxbhlxtocleksbvvho:[SUPABASE_DATABASE_PASSWORD]@aws-0-eu-west-2.pooler.supabase.com:5432/postgres?connection_limit=1"
DIRECT_URL="postgresql://postgres:[SUPABASE_DATABASE_PASSWORD]@db.wufxbhlxtocleksbvvho.supabase.co:5432/postgres"
JWT_SECRET="[LONG_RANDOM_PRODUCTION_SECRET]"
CORS_ORIGIN="https://[YOUR_APP_HOST]"
MEDIA_STORAGE_PROVIDER="supabase"
SUPABASE_URL="https://wufxbhlxtocleksbvvho.supabase.co"
SUPABASE_SERVICE_ROLE_KEY="[SUPABASE_SERVICE_ROLE_KEY]"
SUPABASE_STORAGE_BUCKET="media"
ALLOW_PREVIEW_MEMBERSHIP_CHECKOUT=false
ALLOW_PRODUCTION_DEMO_SEED=false
EXPO_PUSH_DELIVERY_ENABLED=false
```

Do not put `SUPABASE_SERVICE_ROLE_KEY` in Expo, Rork, GitHub, or public frontend variables.

## After deployment

When Replit gives you the deployed API URL, set:

```env
EXPO_PUBLIC_API_URL="https://[YOUR_REPLIT_API_URL]"
EXPO_PUBLIC_RORK_API_BASE_URL="https://[YOUR_REPLIT_API_URL]"
EXPO_PUBLIC_REQUIRE_AUTH=true
```

Then run:

```powershell
pnpm production:status
pnpm production:check
```

Production is complete only when both commands pass.

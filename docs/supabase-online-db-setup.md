# Supabase Online Database Setup

Purpose: connect the API to an online Supabase Postgres database without changing the current product schema yet.

## 1. Create Supabase Project

1. Go to `https://supabase.com/dashboard`.
2. Create a new project.
3. Choose a region close to the API host.
4. Save the database password in a password manager.

## 2. Copy Connection Strings

In Supabase:

1. Open Project Settings.
2. Open Database.
3. Copy both connection strings:
   - pooled or transaction pooler URL for app runtime
   - direct connection URL for Prisma schema pushes/migrations

Use them like this:

```env
DATABASE_URL="postgresql://..."
DIRECT_URL="postgresql://..."
```

Rules:

- `DATABASE_URL` is used by the running API.
- `DIRECT_URL` is used by Prisma for `db:push` and migrations.
- Never expose either value to Expo/Rork frontend env vars.
- Never commit real Supabase credentials.

## 3. Local API Env

Create or update `apps/api/.env`:

```env
DATABASE_URL="SUPABASE_POOLED_CONNECTION_STRING"
DIRECT_URL="SUPABASE_DIRECT_CONNECTION_STRING"
JWT_SECRET="GENERATE_A_LONG_RANDOM_SECRET"
PORT=4000
CORS_ORIGIN="http://localhost:8091,http://localhost:3000"
MEDIA_UPLOAD_DIR="data/uploads"
MEDIA_PUBLIC_BASE_URL="http://localhost:4000"
MEDIA_UPLOAD_MAX_BYTES=5242880
MEDIA_STORAGE_PROVIDER="local"
SUPABASE_URL=""
SUPABASE_SERVICE_ROLE_KEY=""
SUPABASE_STORAGE_BUCKET="media"
EXPO_PUSH_DELIVERY_ENABLED=false
EXPO_PUSH_ACCESS_TOKEN=""
ALLOW_PREVIEW_MEMBERSHIP_CHECKOUT=true
ALLOW_PRODUCTION_DEMO_SEED=false
```

Generate `JWT_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

## 4. Validate Before Writing Schema

Run from repo root:

```bash
pnpm api:db:validate
pnpm api:db:generate
pnpm api:db:connect-check
```

`api:db:validate` and `api:db:generate` do not create tables. `api:db:connect-check` verifies both `DATABASE_URL` and `DIRECT_URL` with a read-only `SELECT 1`, and fails if `DIRECT_URL` points at the Supabase pooler instead of the direct database host.

## 5. Push Current Schema To Supabase

Only after the Supabase connection strings are set:

```bash
pnpm api:db:push
pnpm api:db:seed
pnpm api:db:readiness-check
```

For production, prefer real migrations after schema v1 is finalized. `db:push` is acceptable for the first online development database.

## 6. Start API

```bash
pnpm api:dev
```

For the separate local API track, point the Rork/Expo frontend to the API:

```env
EXPO_PUBLIC_RORK_API_BASE_URL="http://localhost:4000"
```

For the active Supabase-native Rork launch path, leave `EXPO_PUBLIC_RORK_API_BASE_URL` unset and use `EXPO_PUBLIC_AUTH_PROVIDER=supabase` with the production Supabase URL and anon key instead.

## 7. Supabase Storage For Uploaded Media

Local development can keep `MEDIA_STORAGE_PROVIDER="local"`. For online user uploads, create a Supabase Storage bucket and switch the API to Supabase:

```env
MEDIA_STORAGE_PROVIDER="supabase"
SUPABASE_URL="https://YOUR_PROJECT_REF.supabase.co"
SUPABASE_SERVICE_ROLE_KEY="YOUR_SERVER_ONLY_SERVICE_ROLE_KEY"
SUPABASE_STORAGE_BUCKET="media"
```

Rules:

- Create the `media` bucket in Supabase Storage before enabling this, or run `pnpm api:storage:create` after the service role key is configured server-side.
- The bucket must be public if the app should render returned media URLs directly.
- `SUPABASE_SERVICE_ROLE_KEY` must be the server-side service role key, not the anon/publishable client key. Never expose it to Expo/Rork public env vars.
- `MEDIA_PUBLIC_BASE_URL` is required only when `MEDIA_STORAGE_PROVIDER="local"`. Supabase Storage returns public object URLs directly.

How to find the service role key:

1. Open the Supabase project dashboard.
2. Go to Project Settings.
3. Open API.
4. Copy the secret `service_role` key, not the anon/publishable key.
5. Put it only in the API/server environment:

```env
SUPABASE_SERVICE_ROLE_KEY="copied-service-role-key"
```

Do not put this key in:

- `EXPO_PUBLIC_*`
- Rork frontend public env
- Replit frontend env
- committed `.env.example`
- screenshots or chat messages

After adding it locally, run:

```bash
pnpm api:production-preflight
pnpm api:storage:create
pnpm api:supabase:production-check
```

`api:production-preflight` is the first production gate. It checks the API runtime prerequisites before the heavier Supabase checks run:

- `DATABASE_URL` and `DIRECT_URL`
- database connection URLs do not contain placeholder credentials like `[YOUR-PASSWORD]`
- database connection URLs include both username and password
- `DATABASE_URL` uses the Supabase shared pooler host for API runtime connections
- `DIRECT_URL` uses the direct Supabase `db...supabase.co` host for Prisma schema sync/migrations
- `JWT_SECRET` is present and not a dev/placeholder value
- `CORS_ORIGIN` contains valid comma-separated `http://` or `https://` origins with no path/query/hash
- `MEDIA_STORAGE_PROVIDER=supabase`
- `SUPABASE_URL`, `SUPABASE_STORAGE_BUCKET`, and `SUPABASE_SERVICE_ROLE_KEY`
- `SUPABASE_URL` is a valid Supabase `https://...supabase.co` project origin
- `SUPABASE_STORAGE_BUCKET` is a valid lowercase bucket id
- preview membership checkout is disabled
- production demo seeding is disabled
- push delivery is disabled until native token registration is ready
- at least one hidden admin account exists

## 8. Verification

Run:

```bash
pnpm api:supabase:check
pnpm api:supabase:strict-check
pnpm api:smoke
pnpm rork:check
pnpm rork:web:route-smoke
pnpm rork:web:interaction-smoke
```

`api:supabase:check` verifies the technical Supabase connection, seed readiness, and production env smoke. `api:supabase:strict-check` additionally fails when the database is technically seeded but still has production-blocking manual actions, such as missing the first admin account or missing server-side Supabase Storage credentials.

When `SUPABASE_SERVICE_ROLE_KEY` and `MEDIA_STORAGE_PROVIDER="supabase"` are configured in the API environment, run the full Supabase check:

```bash
pnpm api:supabase:full-check
```

`api:supabase:full-check` starts with `api:production-preflight` and includes Storage bucket validation. Without the service role key it is expected to fail before touching Storage.

Before treating the API as production-ready, run the final Supabase production gate:

```bash
pnpm api:supabase:production-check
```

This starts with `api:production-preflight`, then runs the technical Supabase checks, Storage bucket validation, and strict manual-action gate.

## 9. First Admin

Admin/moderation UI needs one real admin user. Do not hardcode this in seed data. Bootstrap the first admin with one-time environment variables:

```bash
BOOTSTRAP_ADMIN_EMAIL="admin@example.com"
BOOTSTRAP_ADMIN_PASSWORD="a-long-random-password"
BOOTSTRAP_ADMIN_DISPLAY_NAME="Admin"
pnpm api:admin:bootstrap
```

In PowerShell:

```powershell
$env:BOOTSTRAP_ADMIN_EMAIL="admin@example.com"
$env:BOOTSTRAP_ADMIN_PASSWORD="a-long-random-password"
$env:BOOTSTRAP_ADMIN_DISPLAY_NAME="Admin"
pnpm api:admin:bootstrap
```

Never commit these values. Keep them in the deployment provider's secret store or enter them only for the one-time command.

`BOOTSTRAP_ADMIN_EMAIL` must be a valid email address. `BOOTSTRAP_ADMIN_PASSWORD` must be 8-256 characters and is required when creating a new admin user. If the user already exists, the command promotes that user to admin and only changes the password when `BOOTSTRAP_ADMIN_PASSWORD` is provided.

The bootstrap command is admin-only by design. It sets `peopleDiscoveryOn=false` and `profileVisibility="none"` so the admin account is not shown publicly in dating/profile discovery.

## 10. Push Notifications

Keep push delivery disabled until the native iOS/Android clients register Expo push tokens:

```env
EXPO_PUSH_DELIVERY_ENABLED=false
```

Only switch this to `true` after device-token registration is verified and `EXPO_PUSH_ACCESS_TOKEN` is configured if the Expo project requires authenticated push requests.

## 11. Current Boundary

This setup starts Supabase as the online Postgres target. It does not yet finalize the production DB schema.

Before production schema work, decide:

- account delete/anonymization policy
- final service provider vs service table split
- profile photo/media table strategy
- block table and report lifecycle
- admin audit log requirements
- membership/payment model

# Production environment template

Use this as the final production environment checklist before running:

```powershell
pnpm production:check
pnpm production:status
```

Do not commit real secrets. Set them in the hosting provider, CI secrets, or local shell session.

## API server

```env
DATABASE_URL="postgresql://postgres.eauapgyhgzzasibwfxpp:[SUPABASE_DATABASE_PASSWORD]@aws-0-eu-central-1.pooler.supabase.com:5432/postgres?sslmode=require"
DIRECT_URL="postgresql://postgres.eauapgyhgzzasibwfxpp:[SUPABASE_DATABASE_PASSWORD]@aws-0-eu-central-1.pooler.supabase.com:5432/postgres?sslmode=require"
JWT_SECRET="[LONG_RANDOM_PRODUCTION_SECRET]"
PORT=4000
API_BASE_URL="https://[YOUR_API_HOST]"
CORS_ORIGIN="https://[YOUR_APP_HOST]"
MEDIA_STORAGE_PROVIDER="supabase"
MEDIA_PUBLIC_BASE_URL="https://[YOUR_API_HOST]"
MEDIA_UPLOAD_MAX_BYTES=5242880
SUPABASE_URL="https://eauapgyhgzzasibwfxpp.supabase.co"
SUPABASE_SERVICE_ROLE_KEY="[SUPABASE_SERVICE_ROLE_KEY]"
SUPABASE_STORAGE_BUCKET="media"
SYNTHETIC_PHOTO_POOL_BASE_URL="https://[YOUR_ADMIN_OR_CDN_HOST]/synthetic-pool"
EXPO_PUSH_DELIVERY_ENABLED=false
EXPO_PUSH_ACCESS_TOKEN=""
PUSH_DELIVERY_SECRET="[LONG_RANDOM_INTERNAL_SECRET]"
ACCOUNT_DELETION_WORKER_SECRET="[LONG_RANDOM_INTERNAL_SECRET]"
EXPO_ACCESS_TOKEN=""
REVENUECAT_WEBHOOK_AUTHORIZATION="[LONG_RANDOM_FULL_AUTHORIZATION_VALUE]"
REVENUECAT_WEBHOOK_SIGNING_SECRET="[LONG_RANDOM_HMAC_SIGNING_SECRET]"
REVENUECAT_ALLOWED_APP_IDS="[REVENUECAT_IOS_APP_ID],[REVENUECAT_ANDROID_APP_ID]"
REVENUECAT_ALLOWED_ENVIRONMENTS="PRODUCTION"
ALLOW_PREVIEW_MEMBERSHIP_CHECKOUT=false
ALLOW_PRODUCTION_DEMO_SEED=false
```

## Mobile app

```env
EXPO_PUBLIC_API_URL="https://[YOUR_API_HOST]"
EXPO_PUBLIC_REQUIRE_AUTH=true
EXPO_PUBLIC_ALLOW_DEMO_ACCESS=false
EXPO_PUBLIC_ENABLE_DEMO_TOOLS=false
EXPO_PUBLIC_ENABLE_E2E_AUTH=false
EXPO_PUBLIC_PAYMENTS_ENABLED=false
EXPO_PUBLIC_PAYMENT_PROVIDER=""
EXPO_PUBLIC_MEMBERSHIP_CHECKOUT_PROVIDER=""
```

## Rork Expo app

```env
EXPO_PUBLIC_SUPABASE_URL="https://eauapgyhgzzasibwfxpp.supabase.co"
EXPO_PUBLIC_SUPABASE_ANON_KEY="[SUPABASE_ANON_KEY]"
EXPO_PUBLIC_SUPABASE_EMAIL_REDIRECT_URL="https://[YOUR_APP_HOST]/auth/callback"
EXPO_PUBLIC_AUTH_PROVIDER="supabase"
EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=""
EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=""
EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID=""
EXPO_PUBLIC_EAS_PROJECT_ID=""
EXPO_PUBLIC_REQUIRE_AUTH=true
EXPO_PUBLIC_PAYMENTS_ENABLED=false
EXPO_PUBLIC_PAYMENT_PROVIDER=""
EXPO_PUBLIC_MEMBERSHIP_CHECKOUT_PROVIDER=""
EXPO_PUBLIC_REVENUECAT_IOS_API_KEY="[REVENUECAT_PUBLIC_IOS_KEY]"
EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY="[REVENUECAT_PUBLIC_ANDROID_KEY]"
EXPO_PUBLIC_REVENUECAT_OFFERING_ID="default"
# Exact SDK product identifiers; both periods required per platform. Gold sales are disabled.
EXPO_PUBLIC_REVENUECAT_IOS_PREMIUM_MONTHLY_PRODUCT_ID=""
EXPO_PUBLIC_REVENUECAT_IOS_PREMIUM_ANNUAL_PRODUCT_ID=""
EXPO_PUBLIC_REVENUECAT_ANDROID_PREMIUM_MONTHLY_PRODUCT_ID=""
EXPO_PUBLIC_REVENUECAT_ANDROID_PREMIUM_ANNUAL_PRODUCT_ID=""
EXPO_PUBLIC_REVENUECAT_PREMIUM_ENTITLEMENT_ID="premium"
EXPO_PUBLIC_REVENUECAT_GOLD_ENTITLEMENT_ID="gold"
```

## Current hard blockers

- `SUPABASE_SERVICE_ROLE_KEY` must be set server-side before the separate Prisma API can run Supabase Storage/media checks.
- `EXPO_PUBLIC_API_URL` must point to the deployed API host only for the separate API/mobile track, not to localhost or a LAN IP.
- The active Rork app must use `EXPO_PUBLIC_AUTH_PROVIDER=supabase` with the production Supabase URL and anon key.
- `EXPO_PUBLIC_REQUIRE_AUTH` must be `true` for production builds.
- `SYNTHETIC_PHOTO_POOL_BASE_URL` must point to the deployed static `/synthetic-pool` folder before importing hosted synthetic pool URLs.
- Keep `EXPO_PUSH_DELIVERY_ENABLED=false` until native clients register push device tokens.

`pnpm production:check` runs the active Supabase-native app/admin launch gate. `pnpm production:status` runs the broader monorepo audit, including the separate Prisma API track, and can remain blocked until that API is intentionally aligned with the Supabase schema or retired from the release path.

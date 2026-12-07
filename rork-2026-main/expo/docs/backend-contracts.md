# Backend Contracts

KurdLove production is Supabase-native. The active mobile app talks to Supabase through the helpers in `lib/api`, and the active operator/admin surface is the web dashboard at `/admin`.

The older Prisma/API server can still exist for legacy smoke tests and local tooling, but it is not the production launch path for the app or admin dashboard.

## Production Runtime

Required mobile environment:

```text
EXPO_PUBLIC_AUTH_PROVIDER=supabase
EXPO_PUBLIC_SUPABASE_URL=<production Supabase URL>
EXPO_PUBLIC_SUPABASE_ANON_KEY=<production anon key>
EXPO_PUBLIC_REQUIRE_AUTH=true
```

Required web admin environment:

```text
NEXT_PUBLIC_SUPABASE_URL=<production Supabase URL>
NEXT_PUBLIC_SUPABASE_ANON_KEY=<production anon key>
```

## Mobile App Data Contracts

The app must use Supabase-backed helpers for production data:

- `lib/api/auth.ts`
- `lib/api/profiles.ts`
- `lib/api/social.ts`
- `lib/api/events.ts`
- `lib/api/questions.ts`
- `lib/api/services.ts`
- `lib/api/reports.ts`
- `lib/api/notifications.ts`
- `lib/api/membership.ts`
- `lib/api/settings.ts`
- `lib/api/push.ts`

Production rules:

- A validated live auth session is required before live app access is marked active.
- Public reads must hide deleted, suspended, incomplete, blocked, or unavailable owners.
- Public reads must hide synthetic profiles and synthetic-owned public content.
- Direct detail routes must use the same public visibility rules as list screens.
- User mutations must bind to the authenticated Supabase user, not to a caller-provided user id.
- Self-interactions such as swiping, messaging, reviewing, following, or contacting your own profile/service must be blocked.

## Reports And Moderation

Mobile users create reports through the live reports helper. Moderation actions are not exposed inside the mobile app.

Admin moderation, user status changes, service review, content review, payments, audit logs, and production readiness are handled by the web admin dashboard at:

```text
http://127.0.0.1:3000/admin
```

The mobile routes below are boundary screens only:

- `/admin-dashboard`
- `/admin/users`
- `/admin/moderation`
- `/admin/services`
- `/admin/events`

They must show an auth boundary or the `Admin is on web only` message. They must not contain mobile moderation controls, preview admin unlocks, or API-admin action buttons.

## Storage And Media

Production media must use Supabase Storage and live media tables. Public surfaces must only render approved, non-deleted media owned by visible users or visible content.

## Legacy API

The legacy `/api/...` server and Prisma schema remain for compatibility checks and local non-production tooling. Do not add new mobile production features against that API. New production app features should be Supabase-native and covered by `supabase:live-surface-check`.

## Verification

Use these checks when changing production app/admin contracts:

```bash
pnpm supabase:live-surface-check
pnpm implementation:check
pnpm rork:check
pnpm admin:status
```

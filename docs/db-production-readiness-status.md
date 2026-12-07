# Database Production Readiness Status

Last updated: 2026-06-16

Scope: Supabase/Postgres API readiness for the current `designfinish` baseline.

## Current Status

- Supabase Postgres connection is configured locally.
- Prisma schema validates.
- Prisma Client generates.
- Database seed/readiness data exists.
- Demo seed data has been converted into database seed data.
- Service provider seed data now exists as first-class `ServiceProvider` rows, linked from `Service.providerId`.
- New service provider creation now writes a first-class `ServiceProvider` row and links the created `Service.providerId` in the same transaction as listing/payment preview records.
- Service provider deletion now marks the service, provider profile, and listing rows removed/hidden in one transaction.
- Service provider creation now also registers direct profile/cover/gallery image URLs as `MediaAsset` rows for service media audit and account deletion lifecycle.
- Post, story, and event creation now register direct media/cover URLs as `MediaAsset` rows in the same transaction as the content row.
- Registration and profile update flows now register profile image URLs as `MediaAsset` rows so profile media follows the same audit and soft-delete lifecycle.
- First-class moderation/audit tables now exist for `Block` and `AdminAction`.
- Settings block updates now sync into `Block` rows while keeping the existing settings response contract.
- Admin moderation, event, and service actions now create `AdminAction` audit log rows.
- Conversation seed data now exists as first-class `Conversation` rows, linked from `Message.conversationId`.
- Message send now creates or updates the matching `Conversation` row and stores `Message.conversationId` for the sender/recipient pair.
- Payment transaction seed data now exists as first-class `PaymentTransaction` rows, linked from `Membership` and ready for later payment provider refs.
- Service category seed data now exists as first-class `ServiceCategory` rows, with parent/child category support and optional `Service.categoryId`.
- Service listing seed data now exists as first-class `ServiceListing` rows, with period/status/expiry support and optional payment transaction linkage.
- Media seed data now exists as first-class `MediaAsset` rows for profile photos, posts, service providers, services, and event cover images.
- `/api/media` now persists upload metadata into `MediaAsset` while keeping the existing upload response contract.
- Profile photos now support soft-delete timestamps. Replacing profile photos marks previous active rows as `REMOVED` with `deletedAt` instead of hard-deleting them.
- Account soft delete now hides service provider profiles and service listing rows, not only the underlying service rows.
- First admin account has been bootstrapped in the current Supabase project and is hidden from public discovery.
- Normal Supabase check passes.
- Strict production readiness is intentionally blocked until owner-only Supabase Storage service role credentials are configured.
- Strict production readiness now also blocks unsupported `profileVisibility` values. Allowed values are `everyone`, `premium`, and `none`.
- Strict production readiness now also blocks stale privacy references to deleted or banned accounts in settings/block data.
- Strict production readiness now blocks if preview membership checkout is enabled in the runtime environment.
- Strict production readiness now blocks unsupported membership, payment transaction, and service listing status/period values.
- Strict production readiness now blocks unsupported conversation, message request, RSVP, and report status values.
- Strict production readiness now blocks messages without conversations, mismatched message/conversation participant pairs, and self-conversation rows.
- Production preflight now also blocks invalid Supabase runtime/direct database URLs, missing/unsafe `JWT_SECRET`, missing/invalid `CORS_ORIGIN`, invalid Supabase URL/bucket values, enabled production demo seeding, and any production launch attempt with `MEDIA_STORAGE_PROVIDER` set to `local`.

## Current Seed Counts

Latest verified online Supabase readiness:

- users: 8
- profiles: 7
- profile photos: 5
- media assets: 145
- user settings: 8
- memberships: 1
- payment transactions: 20
- posts: 2
- post comments: 3
- post likes: 0
- stories: 1
- story likes: 0
- post comment likes: 0
- services: 19
- service providers: 3
- service categories: 94
- service listings: 19
- service reviews: 2
- events: 2
- event attendees: 2
- conversations: 1
- messages: 2
- message requests: 2
- questions: 2
- answers: 3
- notifications: 2
- saved items: 2
- reports: 1
- blocks: 0
- admin actions: 0
- profile follows: 0
- profile connections: 0
- dating actions: 0
- push devices: 0

`blocks` and `adminActions` are covered by API smoke/runtime flows. Stable seed readiness may show 0 rows because smoke cleanup removes its own block and admin action test artifacts after verification.

`PaymentTransaction` currently stores preview/seed payment records only. Real payment provider integration remains disabled until Stripe/payment keys and webhook handling are implemented.

`MediaAsset` currently stores seeded external image URLs and upload metadata. Real Supabase Storage upload verification remains blocked until `SUPABASE_SERVICE_ROLE_KEY` is configured server-side and the storage bucket check passes.

Account soft delete now hides user-owned `MediaAsset` rows with `status=HIDDEN` and `deletedAt` so uploaded/profile/service/event media follows the same privacy lifecycle as the deleted account.

Account soft delete also hides profile photo rows with `status=HIDDEN` and `deletedAt`, so profile media keeps an audit-safe removal timestamp.

Account soft delete also hides service provider profiles with `status=HIDDEN`, `listingStatus=removed`, and `deletedAt`, and marks owned service listing rows as `removed`.

API smoke cleanup now removes its own uploaded media asset rows, preview payment transactions, block rows, and admin action rows, so repeated smoke runs do not leak test artifacts into Supabase readiness counts.

Seed message rows are linked to first-class `Conversation` rows. Readiness currently reports `messagesMissingConversations=0`, `messagesWithMismatchedConversations=0`, and `selfConversations=0`.

`postLikes`, `storyLikes`, `postCommentLikes`, `profileFollows`, `profileConnections`, and `datingActions` are runtime interaction tables. Zero rows means no current live interactions are stored after the latest cleanup/seed state; the tables and API routes are still covered by build/smoke checks.

## Production Blockers

Current production-blocking API item for the separate Prisma API track: Supabase Storage service role key. The first admin account is already bootstrapped for the current Supabase project, and preview membership checkout is disabled in the local API env.

Current production-blocking app release item: EAS preview/production Rork builds must receive the production Supabase public env before native release:

- `EXPO_PUBLIC_AUTH_PROVIDER=supabase`
- `EXPO_PUBLIC_SUPABASE_URL=https://wufxbhlxtocleksbvvho.supabase.co`
- `EXPO_PUBLIC_SUPABASE_ANON_KEY`
- `EXPO_PUBLIC_REQUIRE_AUTH=true`

These values may be configured in EAS Dashboard/environment variables instead of committed to `eas.json`. Do not set `EXPO_PUBLIC_API_URL` or `EXPO_PUBLIC_RORK_API_BASE_URL` for the active Supabase-native Rork launch path.

### 1. First Admin Account

Status: complete for the current Supabase project

Reason: admin/moderation UI requires a real admin account. This must not be hardcoded into seed data.

The bootstrap command creates or promotes an admin-only account and hides it from public discovery by setting `peopleDiscoveryOn=false` and `profileVisibility="none"`.

`pnpm api:db:readiness-strict-check` also blocks production if any admin account is still publicly discoverable.

Current verification: readiness reports `adminUsers=1` and `publicAdminUsers=0`.

Re-run only if a new Supabase project/database is created:

```powershell
$env:BOOTSTRAP_ADMIN_EMAIL="admin@example.com"
$env:BOOTSTRAP_ADMIN_PASSWORD="a-long-random-password"
$env:BOOTSTRAP_ADMIN_DISPLAY_NAME="Admin"
pnpm api:admin:bootstrap
```

Verification:

```powershell
pnpm api:db:readiness-strict-check
```

### 2. Supabase Storage Service Role

Status: blocking

Reason: real media uploads need server-side Supabase Storage access. The service role key must never be exposed to Expo/Rork frontend env vars.

Required environment:

```env
MEDIA_STORAGE_PROVIDER="supabase"
SUPABASE_URL="https://wufxbhlxtocleksbvvho.supabase.co"
SUPABASE_SERVICE_ROLE_KEY="server-side-service-role-key"
SUPABASE_STORAGE_BUCKET="media"
```

Required action:

```powershell
pnpm api:storage:create
```

Verification:

```powershell
pnpm api:supabase:full-check
```

### 3. Frontend Supabase Build Env

Status: blocking before native/app release

Reason: production and preview builds set `EXPO_PUBLIC_REQUIRE_AUTH=true` and demo/local fallback is disabled. The active Rork app authenticates and loads launch data through Supabase, so the frontend build must point at the production Supabase project.

Required EAS environment:

```env
EXPO_PUBLIC_AUTH_PROVIDER="supabase"
EXPO_PUBLIC_SUPABASE_URL="https://wufxbhlxtocleksbvvho.supabase.co"
EXPO_PUBLIC_SUPABASE_ANON_KEY="[SUPABASE_ANON_KEY]"
EXPO_PUBLIC_REQUIRE_AUTH=true
```

Rules:

- Use the production Supabase HTTPS origin only.
- Do not use `localhost`, `127.0.0.1`, or a Prisma API URL as the active Rork data source.
- Do not put database credentials, Supabase service role keys, or Prisma connection strings in frontend env.
- `EXPO_PUBLIC_API_URL` is only for the separate `apps/mobile`/API track.
- Leave `EXPO_PUBLIC_RORK_API_BASE_URL` unset for the current Supabase-native launch path.

Verification:

```powershell
pnpm config:check
pnpm frontend:live-data-path-check
pnpm mobile:typecheck
pnpm rork:check
```

Then run a manual preview build against the hosted API and complete auth/onboarding/feed/swipe/service/message flows.

### 4. Push Notifications

Status: not blocking while disabled

Reason: native iOS/Android clients must register Expo push tokens before push delivery is enabled.

Required production setting until native rollout:

```env
EXPO_PUSH_DELIVERY_ENABLED=false
```

If this is set to `true` before push devices exist, strict readiness blocks production.

### 4. Profile Visibility Data Integrity

Status: blocking if invalid rows exist

Reason: profile visibility controls public discovery and dating profile exposure. Unsupported values can make privacy behavior ambiguous.

Allowed values:

```text
everyone
premium
none
```

Verification:

```powershell
pnpm api:db:readiness-strict-check
```

If the check reports unsupported `profileVisibility` values, normalize those rows before production launch.

### 5. Privacy Reference Data Integrity

Status: blocking if stale rows exist

Reason: deleted or banned accounts must not stay referenced in live privacy controls. Stale references can leave settings/block data inconsistent after account deletion.

Strict readiness checks:

- `UserSettings.hiddenProfileIds` must not contain deleted or banned user ids.
- `UserSettings.blockedProfileIds` must not contain deleted or banned user ids.
- `Block` rows involving deleted or banned accounts must not remain `ACTIVE`.

Verification:

```powershell
pnpm api:db:readiness-strict-check
```

If this check fails, remove stale ids from settings arrays and mark affected active block rows as `REMOVED`.

### 6. Payment Preview Gate

Status: blocking if preview checkout is enabled

Reason: current membership checkout and restore flows are preview-only. Real paid membership must use a payment provider and webhook-confirmed membership updates.

Required production setting:

```env
ALLOW_PREVIEW_MEMBERSHIP_CHECKOUT=false
```

Verification:

```powershell
pnpm api:db:readiness-strict-check
pnpm api:smoke:production
```

Preview `PaymentTransaction` rows may exist in seeded/demo data, but preview checkout must stay disabled before production launch.

### 7. Payment and Listing Status Integrity

Status: blocking if invalid rows exist

Reason: several payment/listing fields are currently string fields because payment provider integration is not final. Readiness must catch unsupported values before production.

Allowed values:

```text
Membership.status: inactive, active, restored, cancelled
ServiceListing.status: active_preview, pending_payment, removed
ServiceListing.period: day, week, month, year
PaymentTransaction.status: pending, succeeded
```

Verification:

```powershell
pnpm api:db:readiness-strict-check
```

### 8. Social and Moderation Status Integrity

Status: blocking if invalid rows exist

Reason: messaging, event RSVP, and moderation flows also use string status fields until the production schema is finalized. These values must stay inside the current API-supported sets.

Allowed values:

```text
Conversation.status: active
MessageRequest.status: pending, accepted, declined
EventAttendee.status: interested, going
Report.status: open, reviewing, dismissed, resolved
```

Verification:

```powershell
pnpm api:db:readiness-strict-check
```

### 9. Chat Conversation Integrity

Status: blocking if invalid rows exist

Reason: every persisted message must belong to the correct one-to-one conversation. Messages without a conversation cannot reliably power conversation lists, unread counts, moderation review, or future realtime chat sync.

Strict readiness checks:

- `Message.conversationId` must not be null.
- `Message.conversation` participants must match the message sender/recipient pair.
- `Conversation.participantAId` and `Conversation.participantBId` must not be the same user.

Verification:

```powershell
pnpm api:db:readiness-strict-check
```

If this check fails, backfill `Message.conversationId` from each sender/recipient pair, fix mismatched conversation participants, and remove invalid self-conversation rows before production launch.

## Final Production Gate

Run this for the active Supabase-native app/admin launch path:

```powershell
pnpm frontend:production-env-check
pnpm production:check
```

Run the API checks separately only when the Prisma API is intended to become a production dependency:

```powershell
pnpm api:production-preflight
pnpm api:supabase:production-check
pnpm production:status
```

Expected result before active app/admin production launch:

- frontend production env passes with the production Supabase HTTPS origin and demo/local fallback disabled
- technical Supabase checks pass
- active app/admin build and integrity checks pass
- Supabase data readiness passes with real production users and activity
- no production-blocking manual actions remain

## Verified Commands

Latest verified commands:

```powershell
pnpm api:db:validate
pnpm api:db:generate
pnpm api:db:push
pnpm api:db:seed
pnpm api:smoke
pnpm api:db:readiness-check
pnpm api:supabase:check
pnpm api:check
```

Note: run Prisma/API checks sequentially on Windows. Running multiple Prisma generate/build checks in parallel can temporarily lock `query_engine-windows.dll.node` and produce an `EPERM rename` error even when the schema is valid.

## Do Not Do

- Do not commit `.env`.
- Do not expose `SUPABASE_SERVICE_ROLE_KEY` to frontend env.
- Do not enable preview membership checkout in production.
- Do not enable push delivery until native clients register device tokens.
- Do not seed demo users in production unless intentionally resetting a production demo environment.

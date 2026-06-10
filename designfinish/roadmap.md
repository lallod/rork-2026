# Real User Readiness Roadmap

## Phase 1: Stop Crashes And Route Failures - Done
- Fixed routed-screen null/profile crashes.
- Guarded back navigation where there may be no stack.
- Verified missing params do not crash profile, chat, marketplace/service, event, post, or question routes.
- Removed conditional hook paths across routed screens.

## Phase 2: Make App State Persistent - Done
- Replaced mock-only app state with persisted local state where the app still supports demo/offline flows.
- Persisted user edits, removed profiles, blocks, reports, saved state, and local membership state.
- Kept mock data as seed/demo content, not as the only app state.
- Added offline-safe loading and fallback behavior.

## Phase 3: Real Authentication And Identity - Done For Local API MVP
- Added welcome, login, signup, guest/demo access, and authenticated session persistence.
- Protected private tab and detail flows with route guards.
- Restored session on launch before rendering protected screens.
- Reconciled persisted sessions with stored API tokens and signed out expired or missing-token sessions.
- Seeded profile data from authenticated session identity, then hydrated from API profile data when available.
- Smoke-tested protected deep links and unauthenticated redirects.

## Phase 4: Core User Journeys - Mostly Implemented, Continue QA
- Swipe: like, pass, superlike, match, daily limits, and detail navigation are implemented.
- Profile: view, edit, message, follow, report, block, settings, and privacy flows are implemented.
- Feed: create post, like, comment, share, save, hashtag search, and detail routes are implemented.
- Messages: inbox, unread state, delete, block/report controls, shared entities, image attachments, voice attachments, and service-contact flow are implemented.
- Search: people, posts, events, services, questions, and hashtags are implemented with live/demo data separation.
- Services: service marketplace, create service profile, provider profile, ratings/reviews, map preview, category/subcategory filters, and chat contact are implemented.
- Events: create, browse, detail, RSVP, share, and map/location metadata are implemented.
- Remaining QA: full manual pass on physical iOS/Android devices, especially image picker, push permissions, media uploads, and chat attachments.

## Phase 5: Safety And Moderation - Implemented For MVP, Needs Production Review
- Report reason flow exists.
- Block/unblock management exists.
- Blocked-user filtering is applied across key social/message flows.
- Admin/moderation routes and report management exist in the API.
- API has mutation content-type checks, rate limiting, production CORS restrictions, and auth guards.
- Remaining production work: policy review, abuse thresholds, automated moderation, audit logging, and admin access process.

## Phase 6: Profile Editing And Media - Implemented For Local API MVP
- Device image picking is implemented for profile, post, event, service, and chat media flows.
- API media upload exists through `POST /api/media`.
- Current API stores uploaded media on local/server disk and serves `/uploads`.
- Remaining production work: object storage/CDN adapter, cleanup policy, malware/content moderation, signed upload rules, and storage quotas.

## Phase 7: Push Notifications - Implemented Technically, Needs Native/Production Operations
- Native push permission/token registration exists in the Expo app.
- API push device registration, listing, and removal routes exist.
- API can send Expo push notifications when delivery is enabled.
- Remaining production work: EAS/native credentials, Expo access token if required, delivery monitoring, receipt cleanup, and physical-device QA.

## Phase 8: Payment And Membership - Safe Placeholder, Not Production Payment
- Local/demo membership state exists.
- API membership endpoints exist for local MVP state.
- Real paid memberships and paid service listings are intentionally not wired.
- Remaining production work: choose payment provider/region, add server-side entitlements, webhooks, subscription/listing plans, refund/cancel flows, and App Store/Google Play compliance for mobile purchases.

## Phase 9: Performance And Polish - Ongoing
- Route smoke and interaction smoke pass for mobile and Rork web previews.
- Continue checking large lists, image loading, keyboard behavior, bottom sheets, and mobile viewport layout.
- Add targeted profiling after production data volume exists.

## Phase 10: Launch And Production
- Configure production env vars and secret storage.
- Configure managed Postgres.
- Configure production media storage/CDN.
- Configure native iOS/Android signing, app metadata, icons, splash, and store copy.
- Run web, API, iOS, Android, and physical-device smoke tests before release.

## Current Verification Commands
```bash
pnpm check
pnpm rork:check
pnpm rork:web:route-smoke
pnpm rork:web:interaction-smoke
pnpm mobile:web:route-smoke
pnpm mobile:web:interaction-smoke
pnpm api:build
pnpm api:smoke
pnpm api:smoke:production
pnpm web:build
```

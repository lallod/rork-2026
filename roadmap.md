# Real User Readiness Roadmap

## Phase 1: Stop crashes and route failures ✅ DONE
- Fixed `user-profile.tsx` null/profile hook issues.
- Audited all `router.back()` calls and guard when no stack exists.
- Verified missing params never crash `user-profile`, `chat`, `marketplace`, `event`, or `post` routes.
- Removed conditional hook paths across routed screens.

## Phase 2: Make app state persistent ✅ DONE
- Replaced mock-only state in `AppDataContext` with persisted AsyncStorage.
- Persisted current user edits, removed profiles, blocks, reports.
- Kept mock data only as first-run seed content.
- Added offline-safe loading and fallback behavior.

## Phase 3: Real authentication and identity ✅ IN PROGRESS
- ✅ Added welcome screen with Create account, Sign in, Browse as guest CTAs.
- ✅ Added login screen with email/password form + validation.
- ✅ Added signup screen with name/email/password form + validation.
- ✅ Added `AuthContext` with session state, signIn, signUp, signOut, AsyncStorage persistence.
- ✅ Added `AuthGate` component for protected tab screens.
- ✅ Protected swipe, messages, and profile tabs with AuthGate.
- ✅ Session restored on app launch before rendering protected tabs.
- ✅ Root index redirects to welcome on first load.
- ✅ Authenticated users bypass welcome and go straight to profile.
- TODO: Replace static `currentUser` with authenticated identity after sign-up.
- TODO: Add route guard for deep links into protected screens.
- TODO: Add session refresh handling for expired/missing sessions.
- TODO: Connect auth identity to profile data bootstrap.

## Phase 4: Core user journeys
- Swipe: like, pass, superlike, match.
- Profile: view, edit, message, follow, report, block.
- Feed: create post, like, comment, share, save.
- Messages: inbox, unread state, delete, block, report, chat thread.
- Search: people, posts, events, marketplace.

## Phase 5: Safety and moderation
- Add report reason flow.
- Add block/unblock management.
- Ensure blocked users disappear everywhere.
- Store moderation queue for admin review.
- Add anti-abuse and rate limits.

## Phase 6: Profile editing and media
- Photo upload, reorder, delete, primary photo.
- Validation for name, bio, age, visibility, interests.
- Edit dating and Kurdish profile details.
- Save and revert states.

## Phase 7: Performance and polish
- Reduce rerenders in swipe/feed/messages/profile.
- Improve image loading and caching.
- Fix deprecated web/native styles and noisy warnings.
- Improve empty, loading, and error screens.

## Phase 8: Launch and production
- App metadata, icons, splash, store copy.
- Privacy policy, terms, community guidelines.
- Production env vars and API base URLs.
- Smoke test checklist for web/iOS/Android.

## Suggested order
1. Crashes and route safety ✅
2. Persistence ✅
3. Auth/session and onboarding ✅ (partial)
4. Swipe/profile/messages/feed
5. Moderation
6. Profile editing/media
7. Performance/polish
8. Release prep

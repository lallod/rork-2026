# Real User Readiness Roadmap

## Phase 1: Stop crashes and route failures
- Fix `user-profile.tsx` null/profile hook issues.
- Audit all `router.back()` calls and guard when no stack exists.
- Verify missing params never crash `user-profile`, `chat`, `marketplace`, `event`, or `post` routes.
- Remove any conditional hook paths across routed screens.

## Phase 2: Make app state persistent
- Replace mock-only state in `AppDataContext` with persisted storage.
- Persist current user edits, removed profiles, blocks, reports, likes, matches, and conversations.
- Keep mock data only as first-run seed content.
- Add offline-safe loading and fallback behavior.

## Phase 3: Real authentication and identity
- Add onboarding entry screen with one primary CTA and one skip CTA.
- Add login/signup entry screens after welcome.
- Persist onboarding completion and session separately.
- Restore session on app launch before rendering protected tabs.
- Add a lightweight auth gate that redirects to welcome when no session exists.
- Add explicit signed-in vs guest state in app access.
- Add session loading, session saved, and session cleared states.
- Add route guard behavior for direct deep links into protected screens.
- Add auth-aware profile bootstrap after session restore.
- Add session refresh handling for expired or missing sessions.
- Add guest fallback copy for protected routes.
- Protect profile, feed, messages, and swipe routes when session is missing.
- Replace static `currentUser` with authenticated identity.
- Connect auth state to app access, onboarding, and profile data.
- Next step: add auth shell screens and wire them to session state.
- Next step: show guest fallback messaging on protected routes.
- Next step: load profile data only after auth state is ready.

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
1. Crashes and route safety
2. Persistence
3. Auth/session and onboarding
4. Swipe/profile/messages/feed
5. Moderation
6. Profile editing/media
7. Performance/polish
8. Release prep
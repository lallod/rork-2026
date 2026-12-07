# Frontend Product QA Before Database

Date: 2026-06-11
Baseline repo: https://github.com/lallod/rork-rork-2026-design-finish
Scope: Expo/Rork frontend only. Backend, Prisma, API contracts, payment, and production database were not changed.

## Verification Summary

Automated checks passed:

- `pnpm rork:check`
- `pnpm rork:web:route-smoke`
- `pnpm rork:web:interaction-smoke`

Manual/browser QA covered these representative flows:

- First visit: `/welcome`
- Auth/register/demo access: `/auth`
- Onboarding profile data: `/onboarding-profile`
- Dating swipe and daily actions: `/swipe`
- Feed and hashtag search: `/`, `/search?query=%23Kurdistan&filter=hashtags`
- Services marketplace: `/services`
- Provider profile, multiple services, reviews: `/service-profile?providerId=p1`
- Service map: `/service-map`
- Profile and edit profile: `/profile`, `/edit-profile`

## Fixes Applied During QA

- Auth demo access copy changed from `Continue to KurdLove` to `Continue in demo mode` so it is clear that the button bypasses real registration/onboarding for review/demo.
- Deprecated `pointerEvents` component props were moved into styles in decorative glow components.
- Profile quick-link card now has `minHeight: 44` to satisfy touch-target minimums.

## Product QA Findings

### Must Be Resolved Before Database

1. Auth/demo behavior needs final product decision.
   - Current state: register form exists, but demo skip can still route straight into the app.
   - Before DB: decide whether demo skip remains dev-only, hidden in production, or replaced by real auth-only access.

2. Onboarding and edit-profile fields must become the single source for profile data.
   - Current state: onboarding/edit profile cover the required profile surface well, including About, Kurdish identity, Dating info, Photos, interests, location, age, and bio.
   - Before DB: map each field to final database columns/JSON fields and ensure register -> onboarding -> profile -> swipe reads the same persisted user profile.

3. Image upload needs production storage.
   - Current state: device image picker and public URL paths exist in frontend.
   - Before DB: define media upload/storage flow for profile photos, post media, event covers, service provider logo/cover/gallery.

4. Demo/local state must be separated from live state.
   - Current state: local AsyncStorage modules support demo persistence for feed, comments, likes, messages, events, services, reviews, settings, membership, follows, saved items, moderation, and dating actions.
   - Before DB: keep demo mode for review only; live mode should read/write through API consistently without mixing mock data into live user-facing results.

### Can Wait Until Database/Backend Phase

1. Production push notifications.
   - Frontend package support exists, but production token registration and server notification delivery still belong to backend/native setup.

2. Payment for premium and service listings.
   - Current UI has membership/listing-period concepts, but no production payment flow should be finalized before database and provider/listing ownership are stable.

3. Real provider booking/scheduling.
   - Current product direction is chat/contact only. Booking can wait.

4. Admin moderation persistence.
   - Current admin/review mode is useful for demo QA. Production role checks and moderation persistence need backend enforcement later.

## Data Model Readiness

Recommended database models and primary frontend surfaces:

- `User`
  - Used by auth, session, messages, admin users.
  - Needs id, email/phone, role, status, createdAt, updatedAt.

- `Profile`
  - Used by onboarding, edit profile, profile, user profile, swipe, feed author cards.
  - Needs name, age, gender, location, region, hometown, bio, aboutMe, occupation, education, zodiacSign, personalityType, visibility, verified, premium, online/lastActive.

- `ProfilePhoto`
  - Used by onboarding, edit profile, swipe card, profile, user profile.
  - Needs profileId, url/storageKey, sortOrder, isPrimary.

- `KurdishCultureInfo`
  - Used by onboarding, edit profile, swipe full profile, user profile.
  - Needs dialect, tribe, traditionalDance, favoriteFood, favoriteMusic, values, newrozCelebration, heroes, motherTongueLevel, otherLanguages, diasporaGeneration, connectionToHomeland.

- `DatingPreference` / `DatingInfo`
  - Used by onboarding, edit profile, swipe, swipe filters.
  - Needs lookingFor, relationshipStatus, height, bodyType, smoking, drinking, religion, religiousLevel, wantsChildren, familyOriented, loveLanguage, dealbreakers, idealDate, greenFlags, filter ranges.

- `Post`
  - Used by feed, profile posts, post detail, search, saved items.
  - Needs authorId, content, media, hashtags, counters, visibility/status.

- `Comment`
  - Used by comments sheet and post detail.
  - Needs postId, authorId, body, parentId for replies, counters/status.

- `Reaction`
  - Used by post cards, comments, story likes, question/event/service save states.
  - Needs actorId, targetType, targetId, reactionType.

- `Story`
  - Used by feed story row and story viewer.
  - Needs authorId, media, caption, expiresAt, view/like state.

- `Conversation` and `Message`
  - Used by messages list, chat detail, service contact, event organizer contact, share-to-chat.
  - Needs participants, message body, attachments/shared target refs, read state, request state.

- `Notification`
  - Used by notifications tab and badge counts.
  - Needs recipientId, type, title/body, targetType/targetId, isRead, createdAt.

- `ServiceCategory`
  - Used by services filters and create service profile.
  - Needs slug, label, audience, icon key, subcategories.

- `ServiceProvider`
  - Used by services marketplace, service profile, service map, admin services.
  - Needs ownerId, businessName, categoryId, subcategories, location, bio, profileImage, coverImage, verified, featured/trending/adminReviewed, listing status/period.

- `Service`
  - Used by service profile and create service profile.
  - Needs providerId, name, price indication, duration, description/order.

- `ServiceReview`
  - Used by service profile reviews and rating summary.
  - Needs providerId/serviceId, authorId, rating, body, createdAt, moderation status.

- `Event`
  - Used by events list, event detail, create event, admin events.
  - Needs organizerId, title, description, cover, startDateTime, location, city, category, price, maxAttendees, status.

- `EventRSVP`
  - Used by event detail and event counters.
  - Needs eventId, userId, status, createdAt.

- `Question`
  - Used by questions list, question detail, create question, search.
  - Needs authorId, title, body, category, isAnonymous, status, counters.

- `Answer`
  - Used by question detail.
  - Needs questionId, authorId, body, accepted/upvote state, status.

- `PremiumMembership`
  - Used by premium page, swipe daily limits, settings subscription, profile premium state.
  - Needs userId, plan, status, providerCustomerId, currentPeriodEnd, entitlements.

## Acceptance Criteria Before Starting SQL/Prisma

- Auth/register production behavior is decided and demo skip is gated for dev/review only.
- All onboarding/edit-profile fields have a target model/field.
- Live mode never mixes mock results into production-facing lists.
- Media upload/storage strategy is chosen.
- Route smoke and interaction smoke pass after the final frontend polish pass.
- No known visible buttons below 44pt on primary mobile screens.
- No known dead buttons on main user flows.

# KurdLove – Expo App

## Stack
- Expo SDK 54, expo-router, React Native 0.81, TypeScript, bun
- `react-native-gesture-handler` for swipe gestures
- `expo-blur`, `expo-image`, `expo-haptics`
- `expo-location@19.0.8` — GPS location detection + reverse geocoding
- lucide-react-native icons
- Theme via `expo/contexts/ThemeContext` + `expo/constants/colors.ts`

## Auth / Session
- `expo/contexts/AuthContext.tsx` – session state (loading/guest/authenticated), signIn, signUp, signOut, AsyncStorage persistence with local user registry (simpleHash password storage, no crypto dep)
- `expo/app/index.tsx` – root entry, redirects to `/welcome`
- `expo/app/welcome.tsx` – Redesigned landing page with auto-sliding hero images, stats row, gradient CTA. Slides: Dating / Community / Market / Events.
- `expo/app/login.tsx` – email + password login form; redirects to `/(tabs)/profile` on success
- `expo/app/signup.tsx` – name + email + password signup form; redirects to `/(tabs)/profile` on success
- `expo/components/AuthGate.tsx` – wraps protected screens; shows sign-in/create-account prompt for guests, blank during loading

## Protected tabs (require auth)
- **swipe**, **messages**, **profile** – wrapped with `<AuthGate>`, show sign-in prompt to guests
- **feed**, **marketplace**, **events** – accessible as guest

## Session → Profile Identity Bridge
- `expo/contexts/AppDataContext.tsx` calls `useAuth()` internally and patches `currentUser.name` when a real auth session exists
- This means after sign-up/sign-in, the profile tab shows the user's real name from the session
- `expo/contexts/AuthContext.tsx` must be an ancestor of `AppDataContext` in the provider tree (already the case in `_layout.tsx`)

## Sign-Out
- Settings screen (profile/settings.tsx) imports `useAuth()` and calls `signOut()` on "Log Out" press, then `router.replace('/welcome')`
- "Delete Account" also calls `signOut()` + redirects to welcome

## Screens (tabs)
- **(feed)** – Social feed, stories, post cards, inline event cards (FeedEventCard), inline market cards (FeedMarketCard), infinite scroll via onEndReached, ComposerShortcut in ListHeader (guest-accessible)
- **swipe** – Swipe-to-match profiles (SwipeCard component) (auth-required)
- **messages** – Match messages + Marketplace messages, separate sections (auth-required)
  - Conversation items swipe-left for delete/report/block
- **marketplace** – Kurdish marketplace (products + services) (guest-accessible)
  - index.tsx: search, type tabs (All/Products/Services), category chips (English labels), featured + grid listing cards
  - [id].tsx: full listing detail (all UI strings in English)
  - post.tsx: create listing form (all UI strings in English)
- **events** – Kurdish events, featured hero card + list; tapping any event navigates to `/event-detail` (guest-accessible)
- **profile** – Rich Instagram-style profile with photo grid, tabs (grid/saved/liked), health card, quick-link row, premium promo card (auth-required)

## Modal / Stack Screens
- `/event-detail` – Full event detail screen with RSVP, attendee bar, organizer card, share, save, report
- `/user-profile` – Full user profile detail screen; `userId === 'me'` resolves to currentUser
- `/welcome`, `/login`, `/signup` – Auth flow
- `/create-post` (modal) – Create feed post
- `/edit-profile` (modal) – Full structured profile editor with all pickers (see below)
- `/premium` (modal) – Premium upgrade screen
- `/swipe-filters` (modal) – Swipe filter configuration
- `/events` – Standalone events screen (also navigable from feed)
- `/story-viewer` – Story viewer
- `/admin-dashboard`, `/admin/*` – Admin panel
- `/admin/categories` – Super admin category manager (add/edit/remove profile option lists)

## Edit Profile Screen (expo/app/edit-profile.tsx)
All fields except Name and Bio are now structured pickers:
- **Birthday** — custom Month/Day/Year scroll picker → auto-computes Age + Zodiac sign
- **Gender** — chip select (Man / Woman / Non-binary)
- **Location** — text input + "Auto" GPS button (expo-location reverse geocoding)
- **Hometown** — free text
- **Occupation** — bottom-sheet list picker from OCCUPATIONS registry
- **Education** — bottom-sheet list picker from EDUCATION_LEVELS registry
- **Height** — bottom-sheet list picker (140–200 cm with ft/in display)
- **Body type** — chip select
- **Interests** — multi-select chip grid
- **Kurdish region** — list picker from KURDISH_REGIONS
- **Dialect** — chip select
- **Mother tongue level** — chip select
- **Other languages** — multi-select chips
- **Diaspora generation** — chip select
- **Kurdish values** — multi-select chips
- **Traditional dances** — multi-select chips
- **Looking for** — chip select
- **Relationship status** — chip select
- **Religion** — list picker
- **Religious level** — chip select
- **Smoking / Drinking** — chip select
- **Children** — chip select
- **Love language** — list picker
- **Family oriented** — toggle switch

## Profile Options Registry (expo/constants/profileOptions.ts)
Central registry of all structured option categories. Each option: `{ value, label, emoji }`.
Exports: OCCUPATIONS, EDUCATION_LEVELS, RELIGIONS, KURDISH_REGIONS, DIALECTS, LANGUAGES, LOVE_LANGUAGES, HEIGHT_OPTIONS, BODY_TYPES, GENDERS, LOOKING_FOR, RELATIONSHIP_STATUSES, SMOKING_OPTIONS, DRINKING_OPTIONS, CHILDREN_OPTIONS, RELIGIOUS_LEVELS, MOTHER_TONGUE_LEVELS, DIASPORA_GENERATIONS, TRADITIONAL_DANCES, KURDISH_VALUES, ALL_INTERESTS, ALL_OPTION_CATEGORIES
Also exports: `getZodiacSign(birthday: string)`, `calculateAge(birthday: string)`

## Admin Category Manager (expo/app/admin/categories.tsx)
- Super admin only screen (role check)
- Lists all option categories from profileOptions.ts
- Expand/collapse each category to see options
- Add new option (emoji + label + auto-generated value key)
- Edit existing option
- Delete option (with confirmation)
- Multi-language support note (planned)
- Accessible from admin dashboard quick actions + "Ready now" panel

## Persistence
- `expo/contexts/AppAccessContext.tsx` – persists role, dataSourceMode, hasCompletedOnboarding via AsyncStorage
- `expo/contexts/AppDataContext.tsx` – persists currentUser edits and profile overrides via AsyncStorage
- `expo/contexts/AuthContext.tsx` – persists session (kurdlove.auth) and registered users (kurdlove.users) via AsyncStorage

## Design
- Soft purple/pink palette (Friendzy theme) or dark (MidnightRose)
- Glass headers (BlurView on iOS/native, solid glass color on web)
- Safe area aware, tab bar at bottom (58px height)
- No `colors.input` token — use `colors.secondary` for input backgrounds
- Welcome screen: dark `#0F0819` background, full-height hero image carousel, gradient overlay

## Key files
- `expo/constants/colors.ts` – Theme colors (includes `gold`, `primaryButtonText`, `textSecondary`, `glass`, `glassLight`, `cardBorder`, `success`, `warning`, `info`, `destructive`)
- `expo/constants/profileOptions.ts` – All structured option registries + zodiac/age helpers
- `expo/contexts/ThemeContext.tsx` – Theme provider
- `expo/app/(tabs)/_layout.tsx` – Tab bar with animated icons
- `expo/app/_layout.tsx` – Root stack; registers all named screens
- `expo/app/admin/_layout.tsx` – Admin sub-stack; registers events, users, moderation, categories
- `expo/components/ConversationItem.tsx` – Swipeable conversation item
- `expo/components/SwipeCard.tsx` – Match swipe card (no onReport/onBlock props — moderation via user-profile.tsx)
- `expo/app/user-profile.tsx` – Full user profile detail screen; "me" userId resolves to currentUser
- `expo/app/(tabs)/profile/settings.tsx` – Settings screen with theme, visibility, admin panel, log out
- `expo/app/event-detail.tsx` – Full event detail screen (RSVP, share, organizer, category tags)

## Marketplace mock notes
- Category keys are Norwegian identifiers (e.g. "klær", "håndlaget") — these are TS union type keys, do NOT rename them
- Category labels are now English (Clothing, Handmade, etc.) — changed in `expo/mocks/marketplace.ts`
- Condition keys are Norwegian (ny, som_ny, god, brukt) — labels are English (New, Like New, Good, Used)
- Listing titles/descriptions in the mock data are in Norwegian/Kurdish — this is content data, not UI

## UserProfile type notes
- `birthday?: string` added (ISO format e.g. "1998-03-14"); age and zodiacSign auto-computed from it on save
- No `stats` field — compute post count from photos.length, follower/following counts from compatibility
- No `bioCategory` field — use occupation + location as subtitle
- `profile.id === 'me'` is always the currentUser (the signed-in person's profile)

## Moderation
- Moderation actions (Report / Block) are on `user-profile.tsx` via `ProfileActionMenu`, NOT on SwipeCard
- SwipeCard does not accept onReport/onBlock props — those are silently ignored

## Benign warnings (do not fix)
- `"shadow*" style props are deprecated. Use "boxShadow"` — React Native web, harmless
- `useNativeDriver not supported on web` — benign, expected on web
- `props.pointerEvents deprecated` — benign

## Gotchas
- `AuthProvider` must wrap `AppDataProvider` because AppDataContext calls `useAuth()` internally
- Protected tabs use `<AuthGate>` as the outermost wrapper inside the component body — must use `<>{children}</>` for pass-through (not a wrapping View)
- When rewriting files that contain AuthGate, always do a full rewrite — partial edits on JSX nesting cause subtle bugs
- Feed `renderItem` handles all three types: post → PostCard, event → FeedEventCard, market → FeedMarketCard
- Event cards in `events.tsx` and `FeedEventCard` both navigate to `/event-detail` with `{ eventId }` param
- `expo/app/event-detail.tsx` requires `eventId` param and reads from `mockEvents`
- Admin sub-routes (users, moderation, events, categories) must be registered in `expo/app/admin/_layout.tsx`, NOT in the root `_layout.tsx`
- LANGUAGES array must not have duplicate `value` keys — causes React list key crash

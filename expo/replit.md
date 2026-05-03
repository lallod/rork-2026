# KurdLove – Expo App

## Stack
- Expo SDK 54, expo-router, React Native 0.81, TypeScript, bun
- `react-native-gesture-handler` for swipe gestures
- `expo-blur`, `expo-image`, `expo-haptics`
- lucide-react-native icons
- Theme via `expo/contexts/ThemeContext` + `expo/constants/colors.ts`

## Auth / Session
- `expo/contexts/AuthContext.tsx` – session state (loading/guest/authenticated), signIn, signUp, signOut, AsyncStorage persistence
- `expo/app/index.tsx` – root entry, redirects to `/welcome`
- `expo/app/welcome.tsx` – Create account / Sign in / Browse as guest
- `expo/app/login.tsx` – email + password login form
- `expo/app/signup.tsx` – name + email + password signup form
- `expo/components/AuthGate.tsx` – wraps protected screens; shows sign-in prompt for guests

## Protected tabs (require auth)
- **swipe**, **messages**, **profile** – wrapped with `<AuthGate>`, show sign-in prompt to guests
- **feed**, **marketplace**, **events** – accessible as guest

## Screens (tabs)
- **(feed)** – Social feed, stories, post cards, events inline
- **swipe** – Swipe-to-match profiles (SwipeCard component)
- **messages** – Match messages + Marketplace messages, separate sections
  - Swipe-left (delete/report/block) on each conversation
- **marketplace** – Kurdish marketplace (products + services)
- **events** – Kurdish events
- **profile** – User profile + settings

## Persistence
- `expo/contexts/AppAccessContext.tsx` – persists role, dataSourceMode, hasCompletedOnboarding via AsyncStorage
- `expo/contexts/AppDataContext.tsx` – persists currentUser edits and profile overrides via AsyncStorage
- `expo/contexts/AuthContext.tsx` – persists session and registered users via AsyncStorage

## Design
- Soft purple/pink palette (Friendzy theme) or dark (MidnightRose)
- Glass headers (BlurView on iOS, solid glass color on web)
- Safe area aware, tab bar at bottom (58px height)

## Key files
- `expo/constants/colors.ts` – Theme colors (no `colors.input`, use `colors.secondary` for input bg)
- `expo/contexts/ThemeContext.tsx` – Theme provider
- `expo/app/(tabs)/_layout.tsx` – Tab bar with animated icons
- `expo/components/ConversationItem.tsx` – Swipeable conversation item
- `expo/components/SwipeCard.tsx` – Match swipe card

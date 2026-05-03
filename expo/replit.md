# KurdLove – Expo App

## Stack
- Expo SDK 54, expo-router, React Native 0.81, TypeScript, bun
- `react-native-gesture-handler` for swipe gestures
- `expo-blur`, `expo-image`, `expo-haptics`
- lucide-react-native icons
- Theme via `expo/contexts/ThemeContext` + `expo/constants/colors.ts`

## Screens (tabs)
- **(feed)** – Social feed, stories, post cards, events inline
- **swipe** – Swipe-to-match profiles (SwipeCard component)
- **messages** – Match messages + Marketplace messages, separate sections
  - Swipe-left (delete/report/block) on each conversation
  - Long-press action sheet
- **marketplace** – Kurdish marketplace (products + services)
- **events** – Kurdish events
- **profile** – User profile + settings

## Marketplace (new – full build)
Structure: `expo/app/(tabs)/marketplace/`
- `index.tsx` – Home: glass header with "KurdMarket", search bar, Produkt/Tjeneste tabs, category chips, featured horizontal scroll, 2-column grid
- `[id].tsx` – Detail: image gallery, price, meta chips, description, seller card, "Send melding" CTA → opens chat
- `post.tsx` – Post listing: type selector, photo upload placeholder, title (+ Kurdish title), category picker, condition, price, description, city, delivery toggles, safety notice

## Mock data
- `expo/mocks/marketplace.ts` – 8 Kurdish listings (teppe, mat, fotograf, smykker, oversetter, DJ, festdrakt, event-planlegging), bilingual titles, categories, prices in NOK/EUR

## Design
- Soft purple/pink palette (Friendzy theme) or dark (MidnightRose)
- Glass headers (BlurView on iOS, solid glass color on web)
- Safe area aware, tab bar at bottom (58px height)
- Warm Kurdish-culturally relevant content

## Key files
- `expo/constants/colors.ts` – Theme colors
- `expo/contexts/ThemeContext.tsx` – Theme provider
- `expo/app/(tabs)/_layout.tsx` – Tab bar with animated icons
- `expo/components/ConversationItem.tsx` – Swipeable conversation item
- `expo/components/SwipeCard.tsx` – Match swipe card

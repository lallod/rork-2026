# KurdLove V2 Design Blueprint

KurdLove V2 is a full product redesign of the current mobile app.

The existing app is stable, feature-rich, and beta-ready, but its interaction model and visual system are still rooted in a calm community utility product. V2 shifts KurdLove into a more magnetic, image-led, AI-social direction inspired by Instagram, Tinder, and premium consumer apps.

This document defines:

- what the app does today
- what must change in product structure
- the new visual and motion direction
- how each major screen should behave
- the recommended implementation order

## 1. Product Audit

The current mobile app already supports:

- auth and onboarding
- Home feed
- Ask
- Services
- Events
- People
- Profile
- Search
- Saved
- Notifications
- moderation flows
- settings, support, QA, feedback, and release tooling

The core routes live in:

- [apps/mobile/app/(tabs)/index.tsx](/C:/Users/Lallo/Desktop/codex/1/apps/mobile/app/(tabs)/index.tsx)
- [apps/mobile/app/(tabs)/ask.tsx](/C:/Users/Lallo/Desktop/codex/1/apps/mobile/app/(tabs)/ask.tsx)
- [apps/mobile/app/(tabs)/services.tsx](/C:/Users/Lallo/Desktop/codex/1/apps/mobile/app/(tabs)/services.tsx)
- [apps/mobile/app/(tabs)/events.tsx](/C:/Users/Lallo/Desktop/codex/1/apps/mobile/app/(tabs)/events.tsx)
- [apps/mobile/app/(tabs)/people.tsx](/C:/Users/Lallo/Desktop/codex/1/apps/mobile/app/(tabs)/people.tsx)
- [apps/mobile/app/(tabs)/profile.tsx](/C:/Users/Lallo/Desktop/codex/1/apps/mobile/app/(tabs)/profile.tsx)

The current design language is driven by:

- [apps/mobile/constants/theme.ts](/C:/Users/Lallo/Desktop/codex/1/apps/mobile/constants/theme.ts)
- [apps/mobile/components/common/CardSurface.tsx](/C:/Users/Lallo/Desktop/codex/1/apps/mobile/components/common/CardSurface.tsx)
- [apps/mobile/components/common/Screen.tsx](/C:/Users/Lallo/Desktop/codex/1/apps/mobile/components/common/Screen.tsx)

### Current strengths

- strong functional coverage
- clear modular component system
- clean tab structure
- local persistence and beta tooling
- stable web smoke-test path

### Current weaknesses relative to the V2 goal

- too section-based and utility-first
- too many boxed cards with similar visual weight
- not image-led enough
- not enough emotional hierarchy
- People feels like a directory, not a social or dating product
- Ask behaves like Q&A, not like a live community forum
- tab system is practical, but not addictive or premium-feeling

## 2. V2 Product Direction

KurdLove V2 should feel like:

- a premium AI-social app
- a Kurdish community product with strong emotional pull
- a place for attraction, belonging, identity, and discovery
- something that feels designed, not assembled

Core emotional qualities:

- intimate
- luminous
- soft
- seductive
- social
- aspirational
- high trust

### Reference blend

- Instagram:
  image-led feed, strong editorial hierarchy, polished creator identity
- Tinder:
  swipe mechanics, card drama, emotional pacing, instant decision energy
- AI-native products:
  glow, gradients, smart recommendations, predictive curation, premium motion

## 3. New Information Architecture

The current tab set:

- Home
- Ask
- Services
- Events
- People
- Profile

Recommended V2 tab set:

- Feed
- Forum
- Match
- Events
- Profile

### Changes

- `Home` becomes `Feed`
- `Ask` becomes `Forum`
- `People` becomes `Match`
- `Services` stops being a primary tab and moves into Feed, Search, and Profile discovery surfaces
- `Events` remains a top-level destination
- `Profile` remains top-level but becomes more identity-led

### Why

- five tabs is cleaner than six
- `Services` is valuable, but less emotionally central than Feed, Forum, Match, Events, and Profile
- the strongest product identity comes from community feed plus swipe matching plus local events

## 4. New Visual Language

The current palette is warm and grounded. V2 should move toward a darker, more premium base with controlled glow.

### Theme direction

- background: deep charcoal / velvet black / softened midnight
- cards: layered glass, smoky blur, translucent surfaces
- accents:
  - electric coral
  - aurora pink
  - ice blue
  - mint-lime
- text:
  - high-contrast ivory
  - muted silver-lilac secondary text

### Visual rules

- fewer borders, more depth
- bigger radii on hero surfaces
- gradients used intentionally, not everywhere
- media-first layouts on social screens
- typography should carry status and mood, not just structure
- shadows should feel diffused, not material-card-like

### Typography direction

- display font for large hero titles and high-emotion headings
- modern grotesk for UI labels and metadata
- stronger scale contrast between hero, section title, and meta

### Motion direction

- swipe elasticity
- stack reveal
- parallax hero movement
- subtle shimmer/glow on premium cards
- animated state transitions for like, save, match, and tag-follow

## 5. Screen-by-Screen V2 Plan

## Feed

Current source:

- [apps/mobile/app/(tabs)/index.tsx](/C:/Users/Lallo/Desktop/codex/1/apps/mobile/app/(tabs)/index.tsx)

V2 role:

- primary emotional entry point
- hybrid of social feed, city pulse, and AI-curated discovery

Layout:

- story/status rail at top
- AI-curated hero module: `For you tonight`
- full-bleed feed cards
- inline event and service modules
- floating create action

Should feel like:

- an editorial social stream
- more image, less utility-card stacking

Needed components:

- `StoryRingRow`
- `FeedHeroModule`
- `MediaPostCardV2`
- `InlineEventModule`
- `InlineServiceModule`
- `FloatingComposerDock`

## Forum

Current source:

- [apps/mobile/app/(tabs)/ask.tsx](/C:/Users/Lallo/Desktop/codex/1/apps/mobile/app/(tabs)/ask.tsx)

V2 role:

- living community forum
- threads, tags, hot topics, local discourse

Major functional change:

- move away from question/answer framing
- move toward thread/reply/hashtag framing

New model:

- threads
- replies
- tags
- trending topics
- followed topics
- nearby topics

Suggested top navigation inside Forum:

- `Hot`
- `New`
- `Following`
- `Nearby`

Visual behavior:

- hashtags should be prominent
- cards should feel like creator posts, not knowledge base entries
- composer should invite lightweight posting

Needed components:

- `ForumComposer`
- `HashtagRail`
- `ForumThreadCard`
- `ForumReplySheet`
- `TrendingTopicHero`

## Match

Current source:

- [apps/mobile/app/(tabs)/people.tsx](/C:/Users/Lallo/Desktop/codex/1/apps/mobile/app/(tabs)/people.tsx)

V2 role:

- emotional center of the product
- social + dating + community chemistry

Major functional change:

- list layout becomes swipe-first
- current `PersonCard` is no longer the primary surface

Primary mode:

- full-screen swipe deck
- image/video hero
- profile vibe
- city, language, intent
- compatibility score
- pass / like / save / super-like / connect

Secondary mode:

- `Liked you`
- `New matches`
- `Nearby`
- `Friends and community`

Important product note:

This should not become generic dating. It should feel like:

- Kurdish identity
- local belonging
- trust and warmth
- friendship, relationship, and community possibilities

Needed components:

- `MatchDeck`
- `MatchProfileCard`
- `MatchActionBar`
- `MatchIntentBadge`
- `CompatibilityMeter`
- `MiniMatchListCard`

## Events

Current source:

- [apps/mobile/app/(tabs)/events.tsx](/C:/Users/Lallo/Desktop/codex/1/apps/mobile/app/(tabs)/events.tsx)

V2 role:

- local cultural calendar with premium editorial feel

Layout:

- city hero
- featured event carousel
- list/grid toggle
- event categories with strong iconography

Visual behavior:

- more poster-like
- stronger date treatment
- larger imagery and bolder hierarchy

## Profile

Current source:

- [apps/mobile/app/(tabs)/profile.tsx](/C:/Users/Lallo/Desktop/codex/1/apps/mobile/app/(tabs)/profile.tsx)

V2 role:

- identity surface, not settings dashboard

Layout:

- full hero profile
- media highlights
- vibe tags
- posts
- forum threads
- saved
- matches

Settings should still exist, but Profile should feel like:

- social identity
- status
- trust
- beauty

## Services

Current source:

- [apps/mobile/app/(tabs)/services.tsx](/C:/Users/Lallo/Desktop/codex/1/apps/mobile/app/(tabs)/services.tsx)

V2 role:

- supporting discovery layer
- no longer primary navigation

New placement:

- Feed recommendations
- Search
- Profile shortcuts
- dedicated full page only when navigated to from modules

## 6. New V2 Component System

The current system is clean but too safe. V2 needs a second component family.

Recommended new primitives:

- `GlassPanel`
- `GlowBadge`
- `HeroMediaShell`
- `FloatingDock`
- `SwipeDeck`
- `StoryRingAvatar`
- `AIInsightChip`
- `MatchIntentPill`
- `BlurTabBar`
- `BottomComposerSheet`

Recommended replacements for current high-level cards:

- `FeedPostCard` -> `MediaPostCardV2`
- `QuestionCard` -> `ForumThreadCard`
- `PersonCard` -> `MatchProfileCard`
- `ProfileHeader` -> `ProfileHeroV2`

## 7. Theme V2 Structure

Create a dedicated new theme layer rather than mutating the current one in place.

Suggested files:

- `apps/mobile/constants/theme-v2.ts`
- `apps/mobile/hooks/use-theme-v2.ts`
- `apps/mobile/components/common-v2/*`

Suggested token sets:

- `colors.base`
- `colors.surface`
- `colors.glow`
- `colors.accent`
- `type.scale`
- `radius`
- `shadow`
- `blur`
- `motion`

## 8. Product Copy Direction

The current app copy is calm and practical. V2 copy should be:

- warmer
- more magnetic
- more intimate
- less admin-like
- less utility-like

Examples:

- `Ask` -> `Forum`
- `People` -> `Match`
- `What would you like to ask?` -> `Start a thread`
- `No people in this view yet` -> `No new sparks here yet`
- `Recommended services` -> `Trusted local favorites`

## 9. Suggested Implementation Order

This should be built as a V2 track, not as scattered edits.

### Phase 1: Foundation

- create V2 theme
- create V2 primitives
- create V2 tab bar
- create V2 screen shell

### Phase 2: Match

- rebuild `People` into swipe-first `Match`
- preserve current person data/actions behind the new UI

### Phase 3: Forum

- refactor `Ask` into forum threads with hashtags
- reuse question data temporarily as seed thread data

### Phase 4: Feed

- redesign Home into a true feed
- move services into inline discovery modules

### Phase 5: Profile and Events

- redesign profile hero and social identity layout
- redesign events into a more poster/editorial system

### Phase 6: Cleanup

- rename routes and labels where appropriate
- de-emphasize legacy V1 component family
- keep Settings, Safety, Support, QA, and Feedback on the current utility system until core V2 surfaces are stable

## 10. Non-Goals for V2 Start

Do not try to redesign every utility page first.

Avoid starting with:

- FAQ
- legal
- support
- QA
- feedback log
- account utilities

These matter, but they do not define the product's emotional identity.

The emotional identity will be decided by:

- Feed
- Forum
- Match
- Events
- Profile

## 11. Recommendation

Proceed by creating a parallel V2 surface layer first.

That means:

- do not rewrite the whole current app at once
- build V2 theme and V2 components in parallel
- then migrate the key screens one by one

Recommended first implementation target:

1. `theme-v2`
2. `tabs/_layout.tsx` redesign
3. `people.tsx` -> `Match`
4. `ask.tsx` -> `Forum`

That path gives the fastest visible jump in product quality and identity.

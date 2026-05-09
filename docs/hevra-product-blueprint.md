# Hevra Product Blueprint

## Purpose

This document translates the Hevra product strategy into an actionable build plan for the current repository.

The repo already contains a mobile MVP under `apps/mobile`, but it is still oriented around `KurdConnect` themes such as dating, groups, and a generic diaspora feed. Hevra shifts the product toward a Kurdish community platform centered on:

- Home
- Ask
- Services
- Events
- People
- Profile

The goal is to evolve the existing codebase without losing working foundations like Expo Router, shared components, and mock data hooks.

## Current State

### Mobile app today

The existing mobile app uses:

- Expo + React Native + TypeScript
- Expo Router
- React Query
- Zustand
- Firebase placeholder services

Current bottom tabs:

- Home
- Dating
- Groups
- Chat
- Profile

### Backend today

The API/Prisma layer is heavily shaped around:

- dating preferences
- swipes
- matches
- groups
- posts

This does not yet reflect the Hevra product model for questions, services, events, and people discovery by language and location.

## Target Product Direction

Hevra should be:

- community-first
- local-first
- language-first
- premium-first
- trust-first

### Core MVP surfaces

Bottom navigation should become:

- Home
- Ask
- Services
- Events
- People
- Profile

### Core MVP capabilities

- onboarding
- auth
- profile creation
- language selection
- location suggestion
- local home feed
- questions and answers
- services directory
- events directory
- people discovery
- notifications
- reporting and blocking

## Migration Strategy

We should not treat this as a full rewrite first. The current repository already has working app shell patterns we can reuse.

### Reuse

- Expo Router navigation structure
- screen shell patterns
- common buttons and section headers
- theme token structure
- Zustand auth/app state patterns
- React Query data-fetching layer

### Replace or repurpose

- `Dating` tab -> `People`
- `Groups` tab -> `Services` or `Events` depending on rollout order
- `Chat` tab removed from MVP tab bar and moved to phase 2
- feed copy and mock data rewritten to local Kurdish community use cases
- Prisma schema reshaped around users, profiles, questions, services, events, saved items, notifications, and reports

## Recommended Build Order

### Phase 1: Product and shell alignment

1. Rename product references from KurdConnect to Hevra
2. Replace README and product docs
3. Update theme tokens toward Hevra visual identity
4. Replace tab architecture to match Hevra navigation

### Phase 2: MVP surface conversion

1. Home
2. Ask
3. Events
4. Services
5. People
6. Profile polish

### Phase 3: Data and backend alignment

1. Replace dating/group Prisma models with Hevra models
2. Add language and location-first entities
3. Add questions, services, events, and saved items
4. Add reports and moderation status

### Phase 4: Phase 2 product features

1. chat
2. push notifications
3. stronger recommendations
4. verification flows

## Proposed Information Architecture

### Mobile tabs

- `index.tsx` -> Home
- `ask.tsx`
- `services.tsx`
- `events.tsx`
- `people.tsx`
- `profile.tsx`

### Suggested route additions

- `question/[id].tsx`
- `service/[id].tsx`
- `event/[id].tsx`
- `person/[id].tsx`
- `settings/index.tsx`
- `notifications/index.tsx`

## Product Model Mapping

### Existing screen mapping

- current Home feed can become the Hevra Home shell
- current Dating screen should be replaced by People discovery
- current Groups screen can be retired
- current Chat should be deferred to phase 2
- current Profile remains but needs a stronger Hevra identity

### Existing domain mapping

- `User` stays
- `UserLanguage` stays and becomes more important
- `Interest` stays
- `Post` stays but becomes community/feed content
- `DatingPreference`, `Swipe`, and `Match` should be removed from MVP scope
- `Group` and `GroupMember` should be removed from MVP scope
- new models should be introduced for:
  - Question
  - Answer
  - Service
  - ServiceCategory
  - Event
  - EventAttendee
  - SavedItem
  - Notification
  - BlockedUser

## Short-Term Technical Recommendation

The original product vision called for separate native iOS and Android apps. The current repository, however, is built in Expo/React Native.

The fastest realistic path is:

- keep the current Expo/React Native app for MVP execution
- align the product and data model with Hevra now
- revisit a full SwiftUI + Jetpack Compose split only if product validation justifies a platform rewrite

This keeps momentum while staying honest about the current codebase.

## Immediate Next Deliverables

### Deliverable 1

Refactor the mobile tab structure and create placeholder screens for:

- Ask
- Services
- Events
- People

### Deliverable 2

Rewrite mock data and copy so Home reflects:

- local Kurdish events
- questions from the community
- recommended services
- nearby people

### Deliverable 3

Replace the Prisma schema with a Hevra-aligned MVP schema.

## Decision Guardrails

To protect the product, use these rules:

- do not let dating become the main identity
- do not add phase 2 features into MVP tabs
- do not cut design quality to add more features
- do not postpone language and location logic

## Working Product Statement

Hevra is a premium Kurdish community app where users can meet people, discover events, find services, and ask their community for help in one local, language-aware mobile experience.

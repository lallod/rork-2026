# KurdLove Product Blueprint

## Purpose

This document translates the KurdLove product strategy into an actionable build plan for the current repository.

The repo contains an active mobile MVP under `apps/mobile`. The current implementation has been moved toward the KurdLove direction: local community, services, events, people discovery, and profile flows. Older product material is retained only in legacy docs or the separate `kurdmatch2025` legacy repository.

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
- Ask
- Services
- Events
- People
- Profile

### Backend today

The API/Prisma layer now supports:

- auth and bearer token checks
- local user/profile data
- questions and answers
- services and providers
- events and RSVP
- saved items
- notifications
- reports/admin moderation
- Postgres persistence with demo fallback

## Target Product Direction

KurdLove should be:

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

### Replaced or repurposed

- `Dating` tab became `People`
- the old directory tab was removed from the active app surface
- `Chat` was removed from the MVP tab bar and remains outside the primary tab flow
- feed copy and mock data were rewritten to local Kurdish community use cases
- Prisma schema was reshaped around users, profiles, questions, services, events, saved items, notifications, and reports

## Recommended Build Order

### Phase 1: Product and shell alignment

Status: complete for the active app.

### Phase 2: MVP surface conversion

Status: complete for local MVP readiness.

### Phase 3: Data and backend alignment

Status: local API is aligned enough for MVP smoke and backend hardening. Production data modeling still needs review before deployment.

### Phase 4: Production hardening and growth features

1. real-time chat transport and delivery states
2. production push-notification operations and receipt handling
3. stronger recommendations for dating, services, events, and feed content
4. verification flows for people and providers
5. paid membership and paid service-listing entitlements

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

- current Home feed can become the KurdLove Home shell
- People discovery replaces the old dating-first surface in the active MVP navigation
- old directory/community-club concepts are retired from the active MVP scope
- Chat exists as an MVP messaging/contact surface; production still needs real-time transport, delivery states, and deeper moderation tooling
- current Profile remains but needs a stronger KurdLove identity

### Existing domain mapping

- `User` stays
- `UserLanguage` stays and becomes more important
- `Interest` stays
- `Post` stays but becomes community/feed content
- dating, swipe, match, and dating preferences stay in product scope because KurdLove now combines dating, services, events, and community discovery
- legacy membership-directory models should be removed from MVP scope
- MVP models now exist or should remain represented for:
  - Question
  - Answer
  - Service
  - ServiceCategory or category/subcategory fields
  - Event
  - EventAttendee
  - SavedItem
  - Notification
  - BlockedUser

## Short-Term Technical Recommendation

The original product vision called for separate native iOS and Android apps. The current repository, however, is built in Expo/React Native.

The fastest realistic path is:

- keep the current Expo/React Native app for MVP execution
- align the product and data model with KurdLove now
- revisit a full SwiftUI + Jetpack Compose split only if product validation justifies a platform rewrite

This keeps momentum while staying honest about the current codebase.

## Immediate Next Deliverables

### Deliverable 1

Completed: refactor the mobile tab structure and create MVP screens for:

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

Completed: Prisma schema is KurdLove-aligned for local API MVP coverage. Continue production review for indexes, retention, moderation, paid entitlements, and object-storage needs.

## Decision Guardrails

To protect the product, use these rules:

- keep dating important without letting it hide services, events, safety, or local community utility
- keep production-only features behind safe placeholders until backend/payment/native operations are ready
- do not cut design quality to add more features
- do not postpone language and location logic

## Working Product Statement

KurdLove is a premium Kurdish community app where users can meet people, discover events, find services, and ask their community for help in one local, language-aware mobile experience.

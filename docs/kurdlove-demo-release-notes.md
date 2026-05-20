# KurdLove Demo Release Notes

## Summary

This repository now contains a mature KurdLove demo MVP for mobile, backed by demo data, a mock API, local persistence, and demo-control tooling.

The app is no longer just a static prototype. It supports real flows across onboarding, discovery, content creation, profile activity, saved items, notifications, moderation, and presenter/demo sessions.

Current beta signoff state:

- web bundle now exports cleanly after fixing the `import.meta` runtime issue
- persisted Zustand stores use a bundler-safe runtime shim
- the repo includes a repeatable root smoke test via `pnpm web:smoke`

## Core mobile experience

The KurdLove app now includes:

- onboarding with language, location, interests, and purpose
- auth launcher with demo tours and presenter quick start
- tabs for Home, Ask, Services, Events, People, and Profile
- detail screens for posts, questions, services, events, and people
- create flows for posts, questions, events, and services
- profile edit flow
- saved, search, notifications, and settings
- moderation flows for report and block

## Demo data and backend support

The demo stack now supports:

- local mobile fallback data
- mock API endpoints for home, questions, services, events, people, notifications, saved items, comments, answers, and create flows
- persistent demo backend state stored in a JSON file
- backend reset, reseed, summary, inspector, and preset routes
- local mobile persistence via Zustand + AsyncStorage

## Demo tooling

The app now includes a dedicated demo and presentation layer:

- auth launcher with featured scenario, quick presets, and presenter start
- demo tours for community, events, and services
- presenter mode
- demo inspector
- demo snapshot view with share support
- scenario resume flows from launcher, snapshot, and inspector
- reset, reseed, sync, and backend status tools in settings

## Interaction quality

The KurdLove demo now supports:

- inline save actions on cards and detail screens
- inline like/comment actions for feed posts
- inline follow/connect/save actions for people
- inline actions in notifications and saved lists
- reusable cards for activity, notifications, saved items, and search results
- status badges such as Local, Saved, Draft, Recommended, Featured, Fresh, Following, Connected, and Language match

## Design system progress

The mobile app now uses a shared component layer for:

- cards and card surfaces
- detail heroes and detail sections
- status badges and meta rows
- action pill buttons
- selection chips and option cards
- inline composers
- form fields and submit bars
- activity, notification, and saved cards
- loading skeletons and empty states

## Recommended demo paths

For investor or partner demos:

1. Start from the auth launcher.
2. Use `Community Tour` or `Presenter Community Tour`.
3. Open Home, Ask, one Service, one Event, and one Person profile.
4. Show Saved, Notifications, and Profile activity.
5. Open Settings and show presets, inspector, or snapshot only if needed.

For product QA:

1. Use `Fresh user`.
2. Complete onboarding.
3. Create one post, one question, one event, and one service.
4. Save a few items.
5. Verify they appear in Saved, Profile, and Notifications.

## Verification commands

These checks should stay green:

```bash
pnpm --filter @kurdconnect/mobile typecheck
pnpm web:smoke
cd apps/api
pnpm build
```

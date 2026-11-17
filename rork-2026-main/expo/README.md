# KurdLove Rork Expo App

This is the Rork/Expo client for KurdLove. It is a cross-platform React Native app that runs on web, iOS, and Android through Expo.

Current product scope:

- Kurdish dating and swipe flow
- Social feed, stories, comments, likes, saves, sharing, and hashtag search
- Chat and match-based messaging previews
- Profile, settings, privacy, verification, and membership screens
- Services marketplace UI for service providers and service listings
- Events UI with event discovery, detail pages, and RSVP flow
- Admin and moderation-ready frontend routes

## Tech Stack

- React Native
- Expo and Expo Router
- TypeScript
- React Query
- Zustand
- Lucide React Native
- Local API integration through the monorepo backend

## Run Locally

Install dependencies from the monorepo root:

```bash
pnpm install
```

Start the API:

```bash
pnpm api:dev
```

Start the Rork web app:

```bash
pnpm dev
```

Default local URLs:

- App: http://localhost:8091
- API: http://localhost:4000

For native push notification registration, set `EXPO_PUBLIC_EAS_PROJECT_ID` to the EAS project ID used for the iOS/Android build.

You can also start this Expo app directly from this folder:

```bash
npx expo start --web --port 8091 --localhost
```

## Checks

From the monorepo root:

```bash
pnpm ready
```

This runs the project type checks, builds, mobile web smoke test, Rork checks, and API smoke test.

For only this Expo app:

```bash
npx tsc --noEmit
npm run lint
```

## Backend Status

The app is wired to the local backend API for core data flows. Prisma is used by the API package. If PostgreSQL is not available locally, the API can still run in its current development/demo mode for frontend testing.

Useful backend commands from the monorepo root:

```bash
pnpm api:db:generate
pnpm api:db:push
pnpm api:db:seed
pnpm api:dev
```

## Not Production Ready Yet

These areas still require production implementation before public release:

- Real payment processing for memberships and paid service listings
- App Store and Google Play in-app purchase setup
- Production booking and scheduling for services, if added later
- Production push notification operations: Expo credentials/access token, delivery monitoring, receipt cleanup, and native-device QA
- Production secrets, environment variables, and deployment configuration
- Native iOS and Android build signing, store metadata, and release testing
- Final moderation, privacy, and compliance review

The current services marketplace is intentionally frontend-first. Providers can present service profiles and users can contact them through in-app messages. Booking, scheduling, and payment collection are not active yet.

## Main Folders

```text
app/          Expo Router screens
components/   Shared React Native components
constants/    Theme, colors, spacing, and app constants
hooks/        App hooks
lib/          API client and shared utilities
types/        Shared TypeScript types
```

## Native Builds

Use Expo/EAS for production iOS and Android builds once native configuration, store credentials, payment setup, push notification operations, and production environment variables are ready.

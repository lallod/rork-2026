# Native iOS/Android Readiness Boundary

This repo contains two Expo mobile surfaces, but only one is on the active launch path:

- Active production app: `rork-2026-main/expo`
- Legacy prototype: `apps/mobile`

The legacy prototype must not be built, submitted, or treated as a production dependency.

## Production Native Identity

`rork-2026-main/expo/app.json` is the production native identity:

- scheme: `kurdlove`
- iOS bundle identifier: `com.kurdlove.app`
- Android package: `com.kurdlove.app`

This is the app identity to use for App Store Connect, Google Play Console, EAS production builds, native push credentials, and future iOS/Android release signing.

Expo/EAS is linked as `@lallo/kurdlove` with project ID `d0416f74-338a-46dc-a15d-b5488aee30a3`. Development, preview, and production builds use explicit matching EAS environments. Production build numbers are managed remotely and auto-incremented by EAS.

## Preview Builds

Preview and production builds use the same native app identity because they are builds of the same KurdLove app. Access is separated by EAS profile:

- `preview` is internal distribution and requires a beta invitation.
- `production` creates a store-format artifact but remains invite-only during closed beta. Public signup cannot open until the separate launch approval gate passes.

## Current Native Gate

The codebase is ready to continue native preparation when:

- `pnpm native:readiness-check` passes.
- `pnpm native:assets-check` passes.
- EAS build profiles exist for `development`, `preview`, and `production`.
- `EXPO_PUBLIC_EAS_PROJECT_ID` is documented in the active app env template.
- Native icons, splash images, adaptive icons, and favicons exist for the active Expo app.
- Photo upload dependencies are declared before native release.
- Push notification dependencies are declared before native release.

The app declares explicit user-facing permission reasons for photo-library access, camera access, foreground location, and microphone access. The native release guard verifies these descriptions together with the iOS encryption declaration and simulator profile so they cannot disappear silently.

## Current Cloud Build Evidence

- Android internal build `345dc102-d9a3-4ac1-9bd2-6284e2d2af11` finished successfully from commit `8d1676a2` and produced an installable APK, app version `1.0.0`, build `3`. This build includes the permanent `https://kurdlove-public.pages.dev` policy origin and is the current Android physical-device QA candidate.
- Android internal build `9267f7ec-0d76-4291-a37e-62c99a8035fc` finished successfully and produced an installable APK from commit `adad3fc0`.
- iOS simulator build `32bc7318-a499-4d21-ba05-62b52d8b2bf5` finished successfully from commit `adad3fc0`.
- Android production build `68d4007d-8d7c-4ca9-a4f9-ce39c29c14e7` finished successfully and produced a store-distribution AAB, versionCode 2, from commit `d4777c3d`.
- Sentry source-map auto-upload remains disabled until managed Sentry credentials are available; the release guard enforces this so missing credentials cannot break builds again.
- The Expo account currently has no connected Apple Team or suitable physical iOS distribution credentials. Simulator success proves native iOS dependency installation and Xcode compilation, but it does not replace a signed iPhone/TestFlight build or physical-device QA.

Current Android test build: https://expo.dev/accounts/lallo/projects/kurdlove/builds/345dc102-d9a3-4ac1-9bd2-6284e2d2af11

## Still External Before Real Store Release

These are not code blockers, but must be configured before publishing native apps:

- Apple Developer account and App Store Connect app.
- Google Play Console app.
- iOS push notification credentials.
- Android FCM/push credentials.
- Real device tests for photo upload, location permission, push token registration, auth restore, and onboarding resume.
- Production privacy policy and app store data safety answers.

## Rule

Do not merge native identifier or asset changes unless `pnpm native:readiness-check` and `pnpm native:assets-check` pass after the change. Do not submit `apps/mobile` to either store.

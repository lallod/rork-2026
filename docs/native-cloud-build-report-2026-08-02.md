# Native Cloud Build Report

Last verified: 2026-08-02

## Scope

This report covers the active KurdLove Expo app in `rork-2026-main/expo`, the EAS preview environment, Android internal distribution, and iOS simulator compilation. It does not certify physical-device behavior or store submission.

## Environment verification

- Expo account: `lallo`
- EAS project: `@lallo/kurdlove`
- EAS project ID: `d0416f74-338a-46dc-a15d-b5488aee30a3`
- Supabase project: `eauapgyhgzzasibwfxpp`
- Preview and production EAS environments resolve to the active Supabase project.
- Preview and production anon keys match the local production configuration.
- Closed-beta invite enforcement remains enabled.
- Native readiness, production environment validation, TypeScript, lint, and Expo Doctor 18/18 pass.

## Failure found and fixed

Fresh builds from commit `66a7946c20cdf2316266aa55175ff7e1167f3236` reached native compilation but failed when the Sentry build plugin attempted a source-map upload without a configured Sentry organization, project, or auth token:

- Android failed build: `705659b7-0235-48c1-8c39-49fea7f328ba`
- iOS simulator failed build: `54eaeb23-770b-4624-94a9-0b95eaf18580`

Both failures had the same root cause. Commit `adad3fc01be23a90a199545aa9e606ec0727d624` explicitly sets `SENTRY_DISABLE_AUTO_UPLOAD=true` in preview and production EAS profiles. The native release check now requires that fail-closed setting until managed Sentry credentials are configured.

Runtime crash reporting is not claimed as operational. Source-map upload must be re-enabled only after the DSN, organization, project, auth token, privacy review, and alert routing are verified.

## Successful current builds

### Android

- Build ID: `9267f7ec-0d76-4291-a37e-62c99a8035fc`
- Status: `FINISHED`
- Profile: `preview`
- Distribution: internal
- Commit: `adad3fc01be23a90a199545aa9e606ec0727d624`
- Artifact: APK, 102.61 MB, HTTP 200 verified
- Build page: https://expo.dev/accounts/lallo/projects/kurdlove/builds/9267f7ec-0d76-4291-a37e-62c99a8035fc
- Temporary direct APK: https://expo.dev/artifacts/eas/4fE2uzOkjRl3eDN8IkUycsX_3vKrIZbqtVQbXZdFeAI.apk

This proves current Android cloud compilation and packaging. It does not prove installation, permissions, background/resume, deep links, push, purchases, camera, microphone, location, or device-specific layout.

### Android production store artifact

- Build ID: `68d4007d-8d7c-4ca9-a4f9-ce39c29c14e7`
- Status: `FINISHED`
- Profile: `production`
- Distribution: store
- Version code: `2`
- Commit: `d4777c3d5b270dee3e2899039200116bfd9fca15`
- Artifact: AAB, 70.88 MB, HTTP 200 verified
- Build page: https://expo.dev/accounts/lallo/projects/kurdlove/builds/68d4007d-8d7c-4ca9-a4f9-ce39c29c14e7
- Temporary direct AAB: https://expo.dev/artifacts/eas/GdP0lt1N-rxbzCGTzKfCcsPgCuZtviuK_wl7QVwmjN4.aab

This is a Google Play-compatible package, but it has not been uploaded to Play Console or passed internal testing, Play app signing, Data Safety, content rating, pre-launch reporting, or physical-device QA. The build remains invite-only and keeps payments and push delivery disabled.

### iOS

- Build ID: `32bc7318-a499-4d21-ba05-62b52d8b2bf5`
- Status: `FINISHED`
- Profile: `preview-simulator`
- Commit: `adad3fc01be23a90a199545aa9e606ec0727d624`
- Artifact: simulator archive, 38.79 MB, HTTP 200 verified
- Build page: https://expo.dev/accounts/lallo/projects/kurdlove/builds/32bc7318-a499-4d21-ba05-62b52d8b2bf5

This proves current CocoaPods/Xcode simulator compilation. The archive cannot be installed on an iPhone and is not TestFlight evidence.

The physical iOS credential audit returned `No Apple teams found for account lallo`. A non-interactive preview build then stopped before compilation because EAS could not find credentials suitable for internal distribution. No paid build was started. Apple Developer/App Store Connect membership, an Apple Team, distribution credentials, provisioning, and registered device or TestFlight setup remain external requirements.

## Archive size finding

The inspected EAS transport archive was 127.84 MB across 287 files. A Git pack accounted for 114.21 MB; active source and assets accounted for about 13.63 MB. No synthetic profile-photo pool or user media was present. This affects upload time, not installed app size. Repository-history reduction remains optional housekeeping and must not be mixed into release fixes.

## Remaining native release work

1. Install the current APK on at least one Samsung device and one additional Android class.
2. Run the full physical Android matrix, including permissions, uploads, voice, maps, push routing, offline recovery, and account deletion.
3. Connect the Apple Developer Team, configure signing and provisioning, then produce an iPhone/TestFlight build from one immutable release commit.
4. Run the equivalent iPhone matrix, including Apple sign-in and foreground/background/terminated push behavior.
5. Configure Sentry credentials and alert routing, re-enable source-map upload, and verify symbolicated test crashes without collecting prohibited personal content.
6. Upload the verified AAB to Google Play internal testing only after the Play Console app, app signing, policies, and tester access are ready.
7. Produce a production IPA only after Apple credentials and the external auth, payment, push, privacy, and store gates are complete.

# KurdLove: stale image-picker safety

Package 54, 21 September 2026. Part 1 remains in progress.

## Changes

- The shared camera/library helpers accept the initiating screen/account guard.
- Current ownership is checked before permission, after permission, after the native picker, between image conversions and immediately before returning prepared previews.
- Departed operations return no images and do not display obsolete permission/error alerts. Only private generated results that have not been handed off are reclaimed; originals are retained.
- Guards are connected to post/story composition, direct stories, profile editing, onboarding, event covers, provider images, report evidence and verification selfies.
- Onboarding now rejects same-render double taps and saving while a picker is pending. Late results cannot update a departed account's form or its loading state.
- This does not introduce general unmount cleanup of successfully transferred previews. A local publication or retry may still reference them.

## Fresh Verification

431 focused isolated behavior checks passed:

| Suite | Checks |
| --- | ---: |
| Profile image lifecycle | 70 |
| Auth mutation safety, including onboarding | 63 |
| Creation draft safety | 66 |
| Edit profile safety | 52 |
| Direct story recovery | 42 |
| Report draft safety | 49 |
| Shared media image safety | 63 |
| Remaining-work callbacks, including verification picker | 26 |

26 cases were added in this package: 20 picker lifecycle cases and 6 onboarding cases. Tests cover cancellation, permission denial, conversion failure, departure at asynchronous boundaries, final handoff, batch cleanup, original aliases, successful previews and duplicate requests. Tests use actual source functions with isolated device/storage fixtures, not physical devices.

TypeScript, Expo lint, media-upload integrity, active language review and Sorani catalog coverage passed. Coverage reports 3,121 active user-visible texts and zero missing entries; this is not human linguistic review. Whitespace validation passed.

Final JavaScript exports: `tmp/stale-picker-final`:

- Web: `entry-c8a74618f68970714c9ad6c46f40fa59.js`.
- iOS: `entry-8b1adcd0a2f0918d8d70769549eb9fa5.js`.
- Android: `entry-bbc7e51a6590bd7ff45103439807c5e4.js`.

These are unsigned JavaScript exports, not store builds or native acceptance. Existing Sentry organization/project configuration warning remains open.

## Remaining Boundaries

- Chat image selection/upload needs account AND conversation-recipient lifetime checks, including late upload responses.
- Successful preview ownership after helper return, removal, navigation and draft disposal still needs explicit transfer/release contracts. Guards do not prove that a referenced final image is safe to delete.
- Account guards detect identity changes/unmount, not every focus change in a navigation stack that keeps screens mounted.
- Durable drafts, shared final-media references, cross-runtime coordination, malformed retirement records and administrative reconciliation remain open.
- No fresh full master scan, browser route/visual matrix, authenticated staging, native filesystem or physical mobile test was performed in this package.
- No backend/provider changes, commit, push or publication.

See [the three-part execution plan](../PLAN.md#execution).

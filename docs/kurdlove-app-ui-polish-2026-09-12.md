# App UI polish - 12 September 2026

## Scope

Small visual and information-hierarchy improvements to the Expo app. Existing
theme colors, navigation destinations, data permissions and the Rudaw Sorani
font are preserved. No backend or admin dashboard changes were made for this
request. No deployment, commit or push was performed.

## Before and after

Open `http://127.0.0.1:8201` while the local gallery server is running, or open
`tmp/ui-review-2026-09-12/index.html` directly.

- 71 registered routes, including aliases and five mobile admin access screens.
- 14 additional states: data settings, not-found, comments, five edit-profile
  sections, two own-profile tabs, two member-profile tabs, login and recovery.
- 85 captures in English at 390 x 844 and Sorani RTL at 360 x 844, before and
  after: 340 main screenshots, plus internal scroll-panel screenshots.
- Ten changed screens additionally captured at 1280 px desktop width and ten
  in the existing dark theme at 360 px, Sorani RTL.
- Per-route decisions are in `ui-polish-notes-2026-09-12.json` and the gallery.

The count is routes and states, not 85 unique pages. Retained pages intentionally
look the same. Test portraits, posts and service content are isolated fixtures,
not edits to real accounts. User-written text is not automatically translated.

## Implemented

1. Settings: compact introduction, no duplicate large title, quieter information
   sections, full information text instead of three-line truncation. Existing
   policy text is unchanged. Red destructive action for account deletion.
2. Services: remove oversized introductory copy; compact counts and one row of
   actions bring providers earlier into view.
3. Feed: quieter borders/shadows and no duplicate comment count. Compact branding
   and flexible tabs prevent narrow-screen overlap in feed and services.
4. Events: give the title and three header actions proper room by removing
   redundant branding and explanatory subtitle from that toolbar.
5. Chat: remove the duplicate title and redundant bottom gap above tab navigation.
6. Questions and post detail: remove unnecessary introductory explanation.
7. Premium: replace internal implementation copy with a clear availability
   message. Reduce decorative glow. Purchase and restore gates are unchanged.
8. Profile: allow action labels to wrap within padded buttons.
9. Swipe: size the web photo stage using measured header height, leaving room for
   actions and navigation. Compact premium icon on narrow screens retains its
   accessible label. No matching or swipe-permission changes.

## Verification

- `pnpm rork:check`: TypeScript and lint pass without warnings.
- `pnpm i18n:check`: passes, zero missing classified active-app Sorani strings.
- Existing local Sorani interaction suite: 80 passed, zero failed.
- After the final header/profile/swipe adjustment: nine affected flows rerun,
  all passed; the other 71 were intentionally filtered out for this rerun.
- `node scripts/active-app-payment-integrity-check.cjs`: passes, 24 behavioral
  checks plus payment boundary assertions.
- `node scripts/app-ui-polish-check.cjs`: 70 measured controls fit; no document
  overflow in the captured pages. Targeted header controls and swipe/chat actions
  do not extend into bottom navigation.
- Local web exports completed. The final normal export has test access disabled;
  seven signed-out Sorani route checks pass without console or page errors.
- Gallery verification passes: both editions, all 340 main image links, working
  filtering, no JavaScript errors. The existing app server on port 8098 responds
  successfully and was not replaced by the gallery server.

## Limits and follow-up

This is not a claim of a "100% perfect" app or every possible runtime state.
The evidence covers the route inventory, listed open panels, both writing
directions and selected responsive/theme cases.

- Physical iOS/Android keyboards, OS permission prompts, camera/photo picker and
  external authentication/payment windows require device checks.
- Private photo access is represented by its protected/error state, not a
  successful live private-photo request.
- Remote API traffic is blocked in screenshot fixtures. The two map-containing
  pages record a sandboxed-frame localStorage access error in both before and
  after runs; live map/provider integration is not certified by these captures.
- Notification screenshots show the empty state. Populated notifications are
  covered by the separate local interaction suite, not this screenshot set.
- Onboarding and service creation screenshots show the entry stage and scroll
  panels. Their later form stages were exercised by interaction tests, not all
  captured as separate before/after images.
- Existing product animations are preserved; comparison captures use reduced
  motion. No motion-heavy redesign was introduced.

## Reproduce

`scripts/app-visual-audit.cjs before|after` captures the current local Expo export.
Use `UI_AUDIT_LANGUAGE=ckb` and `UI_AUDIT_WIDTH=360` for Sorani; use
`UI_AUDIT_THEME=dark` for the existing midnight theme. Never overwrite the before
set with a newer build when preserving historical evidence.

`scripts/app-visual-gallery.cjs after` assembles comparisons. Run for each language
edition. `scripts/app-visual-gallery.cjs serve 8201` serves only the local artifact
directory on loopback. `scripts/app-ui-gallery-check.cjs` verifies the gallery.

The fixture build is for isolated local testing only and must not be deployed.
All temporary test-access environment values are process-scoped, not saved to
the app's environment configuration.

# Registration, Sign-In and Consent: Mobile Polish

Date: 27 September 2026. Scope: active Expo frontend, shared public-document UI, two Sorani messages and isolated verification. No backend, authentication policy, live account, consent version or public legal text changed. Nothing published, committed or pushed.

## Completed

- Registration, login and recovery now follow the selected light/dark theme instead of forcing a light form. Selected checkboxes, gender choices and primary actions use the theme's contrasting foreground.
- Reduced the auth image/title footprint and removed the duplicate step/progress header. The approved imagery remains. Content can grow with translated or enlarged text, account-switch links wrap, and step changes return the scroll position to the top.
- Email/password fields retain left-to-right entry in Sorani, with email and current/new-password autofill hints and automatic correction disabled. Directional action arrows follow RTL and no longer collapse beside enlarged labels.
- Registration's expanded policy review and the required-consent screen now expose the same four existing public destinations as welcome. The shared component keeps separate-tab isolation on web, native system-browser error handling, 48-point targets and the translated English-document notice. Opening a link never checks a consent box.
- Birthday selection fits the available height, including landscape and safe-area bounds, with scrollable choices and at least 48-point close/option targets. Narrow field controls use less padding. Reduced-motion preference disables the picker fade.
- Unknown server/network errors no longer depend on an English keyword regex to receive error styling. Only explicit progress/success messages are treated as non-errors. Auth and consent failures have screen-reader alert/live-region semantics.
- Rejected device-storage reads/writes are caught and produce translated draft warnings. A failed initial storage read blocks autosave instead of overwriting the unread draft. Stale completion cannot replace a newer warning, and password fields remain absent from saved drafts. This does not repair malformed legacy JSON; see remaining work.
- Consent layout has a constrained readable width, wrapping actions, theme-aware button/check colors and a 48-point sign-out action. The existing server confirmation, account checks and consent gates are unchanged.

## Verification

- [Final selected scan](../tmp/master-scan/2026-09-27T12-23-52-283Z-d50b3557/results.json): 17 groups pass, including types/lint, translations, route boundaries, auth mutation/session/provider checks, buttons and settings account guards. 203 other groups were not run in this continuation. This is not whole-app launch approval.
- Nine new source cases exercise the actual draft effects, status classifier, theme styles and picker geometry. The 35 shared-document regression cases also pass after extracting the welcome implementation into a shared component. The new source check is registered in the master scan.
- [Final auth browser results](../tmp/auth-mobile-final-2026-09-27/results.json): 16 isolated contexts pass across English/Sorani, light/dark, WebKit 390x844 and 844x390, and Chromium 320x568 with normal and 150% browser text. Checks cover welcome entry, four registration steps, birthday selection, invalid input, rejected signup/login/recovery, consent requirements, failed consent persistence and return navigation. There are 128 document openings with no opener/referrer and 64 intercepted mutation attempts; none reaches a real service.
- The normal auth result does not simulate a successful registration or prove email delivery. Consent tests inject an explicitly fabricated session and server responses into an isolated browser context. No real user is signed in or created.
- [Welcome regression results](../tmp/auth-welcome-regression-2026-09-27/results.json): all 24 contexts pass after sharing the document component, including 96 document openings, all four feature windows and registration/login navigation. Together with the auth suite, 40 final-source browser contexts pass. The welcome popup fixture uses the repository's public-site renderer; neither suite proves current live hosting or legal-content approval.
- [Final web/iOS/Android exports](../tmp/auth-mobile-final-export-2026-09-27/) pass with normal auth paths and E2E/demo enable flags off. These are JavaScript/Hermes exports, not signed native installs. The existing Sentry organization/project configuration warning remains.
- The running local preview at `http://127.0.0.1:8100/auth?mode=register` was opened and visually checked. Expanding policy review showed all four links while both consent checkboxes stayed unchecked and continuation stayed disabled. The temporary browser session was closed; the preview server remains running.
- Before captures: [16-context baseline](../tmp/auth-mobile-before-2026-09-27/results.json). Passing baseline means the previous flow ran, not that the new design assertions passed; those assertions are explicitly disabled in baseline mode.

## Visual Evidence

- Sorani dark registration: [before](../tmp/auth-mobile-before-2026-09-27/webkit-390x844-ckb-midnight-register.png), [after](../tmp/auth-mobile-final-2026-09-27/webkit-390x844-ckb-midnight-register.png).
- English registration after: [390x844](../tmp/auth-mobile-final-2026-09-27/webkit-390x844-en-kurdlove-register.png).
- Sorani credentials after: [390x844](../tmp/auth-mobile-final-2026-09-27/webkit-390x844-ckb-midnight-credentials.png), [320x568 enlarged text](../tmp/auth-mobile-final-2026-09-27/chromium-320x568-ckb-midnight-large-credentials.png).
- Landscape birthday picker after: [844x390](../tmp/auth-mobile-final-2026-09-27/webkit-844x390-en-kurdlove-birthday.png).
- Consent save failure after: [Sorani, dark, 320x568](../tmp/auth-mobile-final-2026-09-27/chromium-320x568-ckb-midnight-consent-error.png).

## Still Open

1. Follow-up: [registration draft safety](kurdlove-registration-draft-safety-2026-09-27.md) adds project isolation, strict reads, late-result protection, cross-tab coordination and bounded cleanup after successful auth. Legacy/damaged data is preserved. Explicit recovery/discard and the separate authenticated onboarding draft remain open.
2. Follow-up: the same change routes all seven authenticated-settings document destinations through the shared validated helper. Private settings routes are not made public.
3. Public documents remain English pre-release content. Final operator/country/support configuration, approved translations and consistent legal versions remain release gates. A working link is not legal-content approval.
4. Real verification/recovery email links, successful signup, configured Apple/Google sign-in and session restoration need staging/provider acceptance. No auth requirement, MFA setting or server policy was weakened here.
5. Physical iOS/Android keyboard, password manager, rotation, system text sizes, accessibility announcements and external-browser return remain untested. Browser engines, text enlargement and exports do not establish physical-device acceptance.
6. Wider app/admin, storage/legacy recovery, monitoring and publication gates remain open in the main plan.

# Welcome Public Documents and Guest Copy

Date: 27 September 2026. Scope: welcome-page frontend, Sorani strings and local verification. No backend, authentication policy, consent record, legal document content or live account was changed. Nothing published, committed or pushed.

## Completed

- Replaced the inert footer text with four accessible links: Terms, Privacy, Community Guidelines and Support. Each uses the existing public site, not a private settings route or a local development address.
- Confirmed the destinations at `https://kurdlove-public.pages.dev/terms`, `/privacy`, `/community-guidelines` and `/support`. The configured public origin can override the existing default. Invalid, local, credential-bearing or parameter-bearing configuration is rejected with visible feedback.
- Web uses real anchors, a separate tab, `noopener` and `noreferrer`. Native uses the system browser with an explicit error path if opening fails. Opening a document never records consent or grants a session.
- Fixed a defect reproduced during browser verification: Expo Link with a touchable child did not forward `target` and `rel` in the shape React Native Web expects. Explicit web-only `hrefAttrs` now preserve the app tab and isolate the document tab.
- Removed Instagram/TikTok decorative pills because the repository did not provide verified account destinations.
- Replaced the four static feature-detail paragraphs with plain guest-facing copy, removing implementation language and future-feature promises. Live content-block titles/bodies and their administration were not changed.
- Added ten Sorani strings, including the footer label, detail paragraphs and failure/accessibility copy. Non-English users see a translated notice that the external documents currently remain in English.
- Preserved the existing design, images, auth destinations, themes and reduced-motion behavior. Footer links wrap and retain at least 48-point touch targets.

## Verification

- 35 focused source cases pass: URL selection/validation, unknown paths, system-browser failures, actual web/iOS/Android event handlers, web-only attributes and footer dimensions. Native calls are mocked; these are not device tests.
- The button scanner now recognizes an imported Expo Link's single direct `asChild` action through the TypeScript syntax tree. Tests still reject missing/empty destinations, unrelated Link components, disabled `asChild`, nested buttons and multiple children. Existing empty-action checks remain intact.
- [Final selected scan](../tmp/master-scan/2026-09-27T11-51-10-161Z-611d3ec8/results.json): 12 groups pass, including type checking, lint, language coverage, startup, route/auth boundaries and button integrity. 207 other groups were not run in this continuation. Catalog coverage reports zero missing strings within its governed inventory; that is not linguistic or whole-product approval.
- [Final browser results](../tmp/welcome-documents-mobile-2026-09-27/results.json): 24 isolated contexts pass across English/Sorani, light/dark, WebKit 390x844 and 844x390, Chromium 360x800, 320x568, 1440x1000 and 150% browser text at 320x568. Checks cover registration/login navigation, all four detail windows and 96 document openings, including desktop Enter-key activation. No unexpected remote writes or page errors were recorded.
- Browser document popups use the actual public-site renderer as an isolated local response fixture. They verify link behavior, no opener/referrer, retained welcome route/language and dimensions, not live hosting availability.
- Independently, [six real public-page GET checks](../tmp/welcome-public-site-read-check-2026-09-27.log) pass for legal, privacy, terms, guidelines, support and account deletion, including expected page titles, navigation and security headers.
- The local preview at `http://127.0.0.1:8100/welcome` was checked against the real public Terms page. It opened the correct heading in a second tab after the host's trailing-slash redirect; the welcome tab remained. The document had no opener and an empty referrer. The temporary browser session was closed; the preview server remains available.
- Normal [web/iOS/Android exports](../tmp/welcome-documents-final-export-2026-09-27/) pass with demo/E2E auth disabled. These are JavaScript/Hermes exports, not signed native installations. The existing Sentry organization/project warning remains.

Screenshots:

- [Sorani dark footer, 390x844](../tmp/welcome-documents-mobile-2026-09-27/webkit-390x844-ckb-midnight-footer.png).
- [English small footer, 320x568](../tmp/welcome-documents-mobile-2026-09-27/chromium-320x568-en-kurdlove-footer.png).
- [English enlarged text](../tmp/welcome-documents-mobile-2026-09-27/chromium-320x568-en-kurdlove-large-text-footer.png).
- [Sorani enlarged text](../tmp/welcome-documents-mobile-2026-09-27/chromium-320x568-ckb-midnight-large-text-footer.png).

## Still Open

1. The live public Terms page explicitly identifies its content as pre-release. Final operator identity, country and monitored support address are not configured. These must be supplied and verified before publication; working URLs do not mean release-ready legal content.
2. Public legal/support documents remain English-only. Approved Sorani translations and content review, consistent versions and the public-site language workflow remain separate work. The app notice is not a substitute for translated documents.
3. Physical iOS/Android external-browser return, screen readers, system text scaling and touch acceptance remain open. Browser emulation and mocked native handlers do not close those checks.
4. Review registration/login and consent-screen mobile/RTL flow next. Authenticated settings still use their existing separately configured document links; this change does not migrate them or expose private routes to guests.
5. Live content administration, wider app/admin acceptance, staging/provider tests, legacy recovery, monitoring and publication gates remain open in the main plan.

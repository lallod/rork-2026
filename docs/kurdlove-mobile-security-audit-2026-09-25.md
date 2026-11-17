# KurdLove Mobile and Security Audit, 25 September 2026

## Scope and Clock

- Requested minimum: three hours of meaningful review, implementation and verification.
- Started: 2026-09-25 02:25:04 UTC. Earliest completion: 05:25:04 UTC.
- Handoff verification completed: 2026-09-25 05:39 UTC, approximately three hours and fourteen minutes of review, fixes and checks.
- Baseline: existing package 88 working tree, including earlier uncommitted work. Existing changes must be preserved.
- Active app: `rork-2026-main/expo`; admin: `apps/web`.
- No publication, deployment, commit, production data mutation, payment, account reset or destructive remote test.
- Browser device emulation, source checks and JavaScript exports are not physical iPhone/Android acceptance.
- No claim that passing selected tests proves a perfect or completely secure application.

## Work Log

### 02:25-02:33 UTC: Baseline and Coverage

- Re-read the active execution plan and package 88 handoff.
- Started the actual default local master scan, not just the scan runner's tests.
- Confirmed that the default runner selects only stages classified as local. External read/write, browser runtime and network stages require explicit selection and are not implicitly included.
- Re-read the route screenshot harness, mobile geometry checks and current release status.
- Existing open examples include older chat history, local read markers, interrupted writes, account/project boundaries, complete mobile visual acceptance and physical/native/provider checks.

## Audit Checklist

- [x] Fresh local source/security/build baseline captured; full rerun and final-source targeted rechecks recorded below.
- [x] Registered mobile route inventory and selected nested states captured (85 views per matrix; not every possible dialog/runtime state).
- [x] Compact iPhone/Android browser layouts, RTL, light/dark and large-text stress reviewed; actual native keyboard and OS constraints remain separate.
- [x] Scoped user journeys and negative cases reviewed: history, drafts, retry, account changes and access boundaries. Remaining contracts are listed below.
- [x] Confirmed scoped defects fixed with focused regression evidence.
- [x] Final full local regression plus targeted rechecks, normal-build artifact/access checks and honest remaining-work summary recorded. External and native acceptance remain open.

## Evidence

- Default master scan: `tmp/master-scan/2026-09-25T02-29-17-219Z-dbdd8c76/results.json`: 155 selected local stages, 145 PASS, 3 ERROR, 7 FINDING. These are stages, not individual test cases. The scan ran while later changes were being made; a final settled-candidate rerun is required.
- Baseline screenshots: `tmp/mobile-security-audit-2026-09-25/before-en-390-iphone-13.json` (85 views, WebKit) and `before-ckb-360-dark-pixel-5.json` (85 views, Chromium, dark theme). Neither manifest reported page errors or document-width overflow. Capturing a view is not proof of complete functionality; some private/live pages display fixture access/error gates.
- Focused repaired checks passed: button accessibility, network policy, write concurrency contract, edit-profile safety, synthetic activity safety and synthetic comment reads.
- Verification recovery behavior passed after the approved/pending presentation change. Recovery and error controls remain covered.
- Local chat storage suite: 57/57 cases, including scoped read markers, same-ID messages in other owners/threads, preserved metadata/order, queued send/read operations, stale account/foreground, storage failure, lost acknowledgement and exact confirmed cache updates.
- Local test web bundle built successfully after changes. It contains isolated test configuration and is not a publishing artifact.

## Findings and Decisions

### Confirmed Product Findings Being Corrected

- Chat custom header replaced the native back affordance without providing a replacement. Added an explicit 48-point back target with inbox fallback, constrained identity text and compact-width avatar handling. Browser verification in progress.
- Several search, form, post/comment and auth controls had sub-44-point targets. Targeted controls now have 48-point minimums without increasing icon sizes or applying a blanket layout transform.
- Verification displayed clipped decorative labels and a submission form even after approval/pending review. Removed redundant label tiles and hide submission-only controls when no recovery/error remains. Existing retry/help paths are retained.
- Service creation used a 318-point introduction with a 40-point title above a six-step form. Reduced it to a compact 160-point introduction, preserving the current visual language and workflow.
- Local incoming messages stayed unread after opening a chat. Added queued, account/foreground-scoped read persistence for only requested loaded IDs, with no conversation reordering, no new thread creation and no optimistic acknowledgement of failed writes.

### Test Infrastructure Findings Corrected

- A new legitimate account-scoped Authorization helper was missing from the explicit header allowlist. Only that header permission was added; direct fetch remains prohibited there.
- A source contract still expected an inline foreground listener after extraction into `useMessageForeground`. It now checks the real hook and its guards.
- Edit-profile tests assumed the first effect was the unload listener. They now mount the actual effects and preserve the original assertions.
- Six community suites shared a fixture that did not load the newly introduced actual message-history validator. The fixture now imports the real implementation, not a permissive mock. Remaining affected suites are included in final regression.

### Boundary Notes

- Local/browser emulation has not verified real Supabase RLS, real cross-account transport, native keyboard/safe areas, notification permission flows, hardware camera/audio, signed app builds or physical devices.
- Older history pagination, account/project retention, server-side message idempotency and the remaining maintained plan are still under review, not implicitly closed by these fixes.

### 02:33-02:55 UTC: First Implementation Pass

- Completed both baseline screenshot inventories and inspected representative feed, swipe, profile, chat, verification, event and service-form views.
- Implemented the targeted UI and local read-state changes above.
- Added source-level regression cases and a browser scenario for inbox read persistence, explicit Back, direct-link fallback and reload.
- Focused browser checks and post-change screenshots are running. No deployment, production mutation or commit was performed.

### 02:55-03:50 UTC: Full Visual Inventory and Account Boundaries

- Inspected all 85 baseline viewports in both English/iPhone WebKit and Sorani/Android Chromium contact sheets. This is 170 viewports, not all possible runtime states or every scrolled panel.
- Captured an additional 85 Sorani/dark/360px views with 1.5x browser text stress. No page errors or document overflow were recorded. Native Dynamic Type remains a separate device check.
- Corrected compact header branding, wrapping quick actions and service categories, profile header/stat sizing, missing and RTL back arrows, welcome content flow, service form density and several clipped labels.
- Added font-scale-aware bottom navigation sizing and automatic bidirectional text shaping for Latin content inside Sorani UI. Targeted final browser checks are in progress.
- Local chat browser checks passed for persisted read state, explicit Back/direct-link fallback, mounted inbox updates and sent-message reload.
- Alternative API message GET no longer marks an entire conversation read. Explicit read writes now validate requested incoming IDs, account/peer scope, malformed requests and bilateral blocks. The app validates exact acknowledgements with account-pinned credentials.
- API isolated handler checks: 49 cases. Shared read-receipt checks: 74 cases. Actual loopback HTTP test: six groups passed with no database or notification provider. The HTTP test includes account spoofing, cross-thread IDs, retries, unauthenticated requests and both block directions.
- Actual HTTP testing found that incomplete/private demo accounts were wrongly rejected by their own push-device registration endpoints. Separated account availability from public profile visibility; deleted accounts remain rejected. No production backend was changed or deployed.
- The broad API smoke suite is NOT passing in no-database mode: its deleted-account story expectation conflicts with the route's deliberate database-unavailable response. This was not hidden by weakening the assertion. Database-backed full-suite execution remains unverified.
- Profile-post pagination now rejects delayed results from a previous account/profile/view, blocks duplicate requests synchronously and presents manual retry after errors. Sixteen actual-callback regression cases passed, including delayed React state updaters.
- Mobile geometry checks: 83 cases passed. Sorani font/direction contract: 14 cases passed. API and app typechecks passed at this checkpoint.
- Visual route selection now fails on unknown routes instead of silently capturing only a subset. A six-view refresh revealed three incorrectly named requested routes; those three are not counted as retested.

### 03:50-05:18 UTC: Interaction Safety, Motion and Final Visual Pass

- Follow writes now use the initiating account credentials and require exact acknowledgement. Screen-level pending/scope guards prevent duplicate taps and late cache/UI changes. Thirty-five focused cases passed.
- Swipe writes now pin account credentials and validate owner, target, action and timestamp. Rewind no longer performs network effects inside a React state updater. Duplicate operations, departure, failed removal/unhide and exact cache/history changes are covered by 49 cases. Pass-and-hide are still separate operations, not a new atomic server transaction.
- Added an app-wide reduced-motion preference with conservative native startup, web media-query support, event cleanup and stale-initial-read protection. Decorative entrance/pulse effects have static visible alternatives. Twenty-four focused cases passed.
- Decorative story loops no longer register as interactions that can delay virtualized-list updates.
- A strict expanded-comment test uncovered a real web regression previously hidden by an optional/early-return assertion. The toolkit's web refresh polyfill created a new animated component type whenever its children changed, resetting the post state. It was replaced in the app's web-only refresh wrapper with stable child identity. Native refresh control remains unchanged.
- New web-refresh checks cover downward/top-only capture, nested scroll position, disabled/pending states, cancellation, drag-back, duplicate release, latest callback, bounded movement and reduced motion (13 cases). Strict comment open/retain/close tests pass with reduced motion in Sorani and normal motion at 320px in English.
- Compact swipe header now separates its title/tools from usage counters. Event covers use natural content height; title/metadata wrapping, safety header density, profile statistics and question headers were polished. Edit-profile save uses an icon with an explicit busy indicator.
- The final geometry pass found and corrected undersized password-recovery links and the saved-items Explore action to a 48-point minimum.
- Visual audit failures now return a failing process status. Expanded comments are asserted before capture. Debug-only React inspection was removed. Test fixture comments use a real local-comment ID shape.
- Full fresh after-captures completed for 85 English/iPhone WebKit views and 85 Sorani/Android Chromium views with 1.5x browser text. No page exceptions or document-width overflow were recorded. The last three target-size changes require the selected final refresh recorded below.
- Repeated master scans found stale test contracts, missing shared fixture imports, an obsolete React Native style constant, an unlocalized activity-indicator import, and a missing test-only environment example. These were corrected; no security assertion was removed to manufacture a pass.

### 05:18 UTC Onward: Candidate Freeze and Handoff Verification

- Final local refresh review found a constant `refreshing={false}` on notifications and a simulated delay/empty pagination path in local feed. Notifications now follow active query state. Local refresh re-reads posts, stories and hidden IDs; it ignores completion from an obsolete request generation. Empty synthetic pagination was removed. The refresh suite now has 17 passing cases.
- The final full master run selected 160 stages: 158 PASS and two ERROR (translation inventory recognized the refresh spinner's technical size literal as visible text; the reduced-motion smoke flag was missing from the environment example). Both were corrected. Final-source targeted rerun: seven stages PASS, including translation, environment, refresh behavior, notification boundaries, button checks and Expo typecheck/lint. This is deliberately not described as a single 161/161 fresh full run.
- Full-run evidence: `tmp/master-scan/2026-09-25T05-08-13-081Z-da818f16/results.json`. Final-source targeted evidence: `tmp/master-scan/2026-09-25T05-25-20-879Z-e0e009fa/results.json`. The full run excluded 34 non-local/runtime/provider stages; they are not silently accepted.
- Final selected refresh covered feed, expanded comments, alerts, saved items and both password-recovery states in both matrices. Final manifests contain 85/85 captures each, zero capture errors, zero page exceptions and zero document-width overflow.
- The English viewport metric pass has no enabled visible control below 40px in either dimension in the recorded viewports. This is not a guarantee about all scrolled content, effective native hit areas, keyboard states or screen-reader order.
- Final strict Sorani reduced-motion browser checks passed for expanded comment retention, collapse and post-menu placement. Earlier normal-motion checks at 320px and chat read-persistence cases also passed.
- Final translation inventory: 3290 active candidate source strings, zero missing; 3184 user-visible candidates. Protected user-generated content is not translated. This is source coverage, not fluent human/native linguistic acceptance.
- Alternative API TypeScript build passed. The documented broad API smoke/database gap remains open.
- Switching local build environment without clearing Metro produced one invalid test run that landed on the welcome gate. The test build was rebuilt with a clean cache and the affected captures passed. Final normal builds also use a clean cache; never reuse a test artifact for publication.
- Updated gallery: `tmp/mobile-security-audit-2026-09-25/index.html`, with English before/after and Sorani large-text captures plus additional scroll panels. Temporary diagnostic inspection code was removed.

### 05:33-05:39 UTC: Final Normal-Build Checks

- Clean all-platform JavaScript export passed for iOS, Android and web. Output: `tmp/mobile-security-audit-final`. These are diagnostic bundles, not signed native applications or store-validated builds. Sentry organization/project configuration is still missing.
- Restored `rork-2026-main/expo/dist` to normal Supabase authentication with required authentication enabled and demo/E2E access disabled. No test-mode artifact was published.
- Artifact secret-pattern check passed on the normal web output. It found the expected Supabase project origin and no configured pattern matches. There were no known secret values available for direct comparison; native binaries, arbitrary obfuscation and runtime data flow are outside this check.
- Injected local test-access state in an isolated browser and visited six protected routes: feed, profile, chat, edit profile and two admin entry routes. All resolved to the welcome gate, with no page errors, console errors or document overflow. This proves the tested client access boundary, not database RLS or complete admin authorization.
- Refreshed the local Expo preview with normal authentication. Its initial `localhost` binding resolved only to IPv6, so `127.0.0.1` refused connections. Restarted the same audit-owned preview with IPv4-first resolution and confirmed it listens on `127.0.0.1:8098`, not a public interface.
- Browser verification passed for welcome rendering and actual Sign in navigation to `/auth?mode=login`, at a 390px mobile viewport: two login inputs, no page/console errors and no horizontal overflow. Evidence: `tmp/mobile-security-audit-2026-09-25/preview-normal-check.json` and the two `preview-normal-*.png` screenshots. No credentials or recovery requests were submitted.
- The optional agent-browser executable is not installed here; verification used the project's installed Playwright. A preliminary check used visible text instead of the button's accessible name and was stopped; the final check uses the actual `Sign in` accessible name.
- Development logs still contain upstream shadow/text-shadow deprecation notices and the expected reduced-motion development notice. They are not described as clean logs or release acceptance. Final touched-file whitespace validation passed.
- Local preview: `http://127.0.0.1:8098/welcome` on this PC only. The preview is left running; it is not an Expo tunnel or a mobile-accessible public URL.

## Remaining Work, Not Waived by This Audit

### Code and Contract Work Before Release Acceptance

1. Add stable older-message pagination. Review the ordinary 200-message limit, 80-membership lookup limit and AI oldest-first 200-message result. Preserve account and scroll position across pages; test duplicate boundaries and delayed responses.
2. Complete authoritative API/AI send idempotency and exact receipts. Client-side acknowledgement validation does not make an ambiguous server write exactly-once. Test lost responses, repeated attempt IDs and conflicting content against the real backend contract.
3. Finish project isolation, retention and account-deletion handling for drafts/copies, message requests and recovery stores. Unproven legacy records must remain recoverable without replaying under another project/account. Cross-tab/process concurrency remains separate from in-runtime queues.
4. Complete deliberate repair/export for malformed active stores and shared-media ownership reconciliation. Do not silently erase damaged records or delete final media without authoritative reference checks.
5. Review remaining account/focus boundaries beyond the touched follow/swipe/profile-post flows. Pass/hide still needs an atomicity decision; a failed second operation must not be described as a completed pair.
6. Re-run the broad API suite with its expected database and resolve the no-database story expectation explicitly. The current isolated HTTP groups do not replace that suite.

### Staging and Admin Acceptance

1. Use two controlled accounts to verify actual RLS, private photo/media access, bilateral blocking, account deletion and late credentials. This session used isolated/local data, not destructive tests against real users.
2. Exercise authenticated admin moderation, permissions, Excel import/export/formula handling, sensitive configuration visibility and audit records. App admin entry/access-gate screenshots do not prove the complete web-admin dashboard.
3. Verify payment sandbox receipts/webhooks, email redirects, push delivery, map providers, alert routing and backup restore. Do not enable production billing or publish as a side effect of tests.
4. Finish monitoring setup (the export still warns about missing Sentry organization/project), dependency/license review and real-device performance budgets. An approximately 8.4 MB uncompressed web entry bundle plus shared chunk is not a measured startup-performance pass.

### Physical iPhone and Android Acceptance

1. Install a controlled native test build; check keyboard avoidance, notches/safe areas, Android back, permission dialogs, camera/library, voice interruption, process death and offline recovery.
2. Test native text scaling, Sorani shaping/direction and VoiceOver/TalkBack, including reduced motion. Browser 1.5x text stress is not Dynamic Type acceptance.
3. Verify notification permissions/deep links, native purchases and foreground/background transitions on both systems.
4. Record device/OS/build, steps, observed result and evidence per case. Only mark a case accepted after it is actually run.

## Handoff Rule

The current work is ready for continued controlled verification, not a blanket claim of 100% completion. The maintained three-part plan remains open. No deployment, store submission, commit, push, real payment or production mutation was performed during this audit.

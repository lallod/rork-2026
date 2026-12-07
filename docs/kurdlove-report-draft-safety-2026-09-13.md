# Report draft and submission safety

Date: 2026-09-13. Fourteenth bounded local package, continuing P01/R08.

Follow-up: [fifteenth package, private report evidence safety](kurdlove-report-media-safety-2026-09-13.md), now addresses the client transport and premature-deletion findings described as next steps below. This report and its browser/build identities remain historical package-14 evidence. Durable recovery, private server cleanup acceptance and synthetic safety transport remain open.

## Reproduction and changes

The first 18 isolated assertions all failed against the previous actual report callbacks. They reproduced duplicate same-render picker/submit/safety actions, stale callbacks after departure, unprotected close, missing successful-exit handling, unsafe post-submit evidence compensation, and optimistic local cache updates before persistence. This is fixture evidence, not a report of a production incident.

- The form is keyed by account, data mode, target and all four contextual parent IDs. A changed target remounts its own state rather than resetting the existing form in a later effect.
- Reason, details and evidence selection participate in the existing translated unsaved-draft dialog. Cancel keeps the draft; clean and confirmed-saved exits do not prompt. Close, in-app navigation and web unload use the shared guard.
- Synchronous picker, submission and hide/block locks prevent duplicate starts before React re-renders. Current-form checks after async boundaries suppress stale state/cache/navigation updates and further form-driven writes.
- Report creation now passes the existing expected-user parameter. This is an additional caller check, not a claim that every transport credential is pinned for the complete request lifecycle.
- Local moderation data is read without silently falling back to an incomplete cache. Cache/success updates follow successful storage and a current-form check.
- Once report creation is attempted, an unknown result is explicitly unconfirmed and the mounted form cannot blindly repeat it. The callback does not delete possibly linked evidence. A failure clearing the local upload journal after a confirmed report does not turn it into a failed report or delete its evidence.
- Upload failure before report creation remains retryable. Raw backend messages are replaced by safe, translated text. The new uncertainty text and close label have Sorani entries.
- The existing iOS keyboard-avoidance frame wraps the form; scroll/tap behavior is explicit. Evidence add/remove and close have 44px minimum targets. Screenshot review found a narrow Done button; it now stretches within its parent with horizontal padding and a browser size assertion.

## Verification status

- **49/49 new isolated cases PASS**, `scripts/report-draft-safety-check.cjs`, using actual extracted form callbacks and key/draft expressions with mocked asynchronous dependencies. No network, real reports or backend changes.
- **15/15 existing report/media cases PASS**, `scripts/discussion-safety-behavior-check.cjs --area=reports`, using actual report API/media/recovery sources and in-memory transport. The fixture now supplies the form guards.
- TypeScript/lint, implementation integrity and i18n checks passed, including in the final master run after the one-style Done-button correction. One old implementation guard depended on exact indentation; it now accepts whitespace while the new behavioral suite also checks that Supabase reporting does not request a legacy API token.
- Initial **18/18 focused browser runs passed** at English 390x844, Sorani RTL 390x844 and English 360x640. They exposed the narrow Done button during visual inspection despite passing the previous assertions. After correction, **18/18 final-build runs PASS** with the stronger Done-button dimensions, image decode/removal/reselection, draft persistence, safe exit, horizontal overflow and captured page-error assertions. Six selected/85 skipped in each final run; no whole-suite browser claim. Selected final Sorani confirmation/dialog and compact evidence screenshots were inspected. The separate legacy mock-API unknown-result browser assertion was updated but not run in this local-fixture matrix; unknown-result behavior is covered by the isolated callback cases.
- New regression suite registered in the default local master runner and settings/account CI. Final normal export and **71/71 explicitly selected signed-out routes PASS** at 390x844 with no captured page errors or horizontal document overflow. These are route/access-entry checks, not authenticated acceptance.
- **86/86 default local master stages PASS**, **34 other registered stages unrun by the runner**. Evidence: `tmp/master-scan/2026-09-13T18-33-33-623Z-0085e9b9/results.json`. Includes final artifact checks, TypeScript/lint, i18n and prior account/publication/media regressions. Browser evidence above ran separately. No live/staging/native approval is implied.
- Focused `git diff --check` and new test/report whitespace checks passed. The Supabase and web API trees remain unchanged. Temporary browser servers closed; previous app/admin work remains intact.

## Limits and next step

- Drafts and the submit-attempt lock are in memory only. This is not durable recovery, idempotency across remounts/devices or proof of exactly-once reporting. An unknown server result needs an explicit reconciliation contract before safe automatic retry can be implemented.
- Private evidence remains in the existing report-media path, not the public composer uploader or a persistent text/image draft journal. Local/demo report storage does not establish real evidence attachment, privacy, retention or delivery.
- The existing generic recovery worker and partial-batch cleanup were not redesigned here. Next: reproduce their behavior while report creation is still pending, after an unknown result, and during account changes. Confirm reference-aware deletion and active-upload lifetime; never infer that an absent/failed read proves a file is unreferenced. Server atomicity/retention contracts and authenticated staging tests remain separate gates.
- Review report and synthetic safety-action transport identity next. The UI suppresses late effects, but a request already dispatched is not cancelled and SDK-internal session changes are not covered by these form fixtures.
- Native picker/keyboard/back gestures, OS process death, secure persistence and physical iPhone/Android acceptance remain untested. Browser viewport tests are not native-device tests. Human Sorani review remains necessary.
- No SQL, RLS, RPC, backend/admin/provider setting, real-content write, deployment, native build order, commit or push. Existing unrelated working-tree changes are retained.

## Evidence identity

Base HEAD: `69f658380854e2dad909d1345e044c22c5ed9fb8`; tests apply to the local working tree, not the base commit alone or remote CI.

Screenshots: `rork-2026-main/expo/.tmp/report-draft-safety/{en-390x844,ckb-390x844,en-360x640}/`. The installed `agent-browser` command is unavailable, so the repository's Playwright suite is used. The existing Sentry organization/project configuration warning remains open.

Final normal web export PASS with demo/E2E access disabled and authentication required. Entry: `entry-03024a59230116894bfed64c38b798bd.js`, 8,150,740 bytes, SHA256 `782D0918550518FFD8DB3024CFB01EE52238F40471B33A418531FD260EA56F94`. This replaces the temporary fixture export. No native build was ordered. The existing port-8098 Metro server (PID 18836) remains running and `/welcome` returns HTTP 200; it serves a development `entry.bundle`, not this static export.

Subsequent draft surface: `settings-detail.tsx` still holds support topic/details in state and has no `useUnsavedChanges`. Its submission already has account checks, so reproduce navigation loss and same-render duplicate-start behavior before changing it. Handle the private report transport/recovery work first, then this remaining P01/R08 form.

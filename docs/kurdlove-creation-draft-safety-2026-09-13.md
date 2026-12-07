# KurdLove: creation draft safety

Date: 2026-09-13. Fifth bounded package of the [remaining-work plan](../PLAN.md#execution). Local implementation only; not a release approval.

## Implemented

- Post, story, event, question and service-profile creation now share the existing profile editor's unsaved-navigation guard. Clean forms leave directly; changed forms ask before discarding. Cancelling keeps entered text and selected media. Successful submission bypasses the discard prompt.
- Draft confirmation and pending-action text, including the cancel label, have Sorani translations. Existing profile-specific wording is preserved.
- Each form is keyed to account/data mode; the post/story form also resets on mode change. Unmount or account change invalidates pending UI callbacks and clears the old form's in-memory state.
- Synchronous submission and picker locks reject duplicate actions before React rerenders. Submission waits for an active picker. Late save, upload, picker and cache-cancellation responses cannot start subsequent UI/cache/navigation work for a departed form.
- Explicit header exits and service-directory navigation use the same guard. Expo SDK 57's installed navigation hooks protect prevented removal; web reload/close uses the browser's native unload confirmation.
- Existing payloads, API implementations, moderation rules, category IDs and design remain unchanged.

## Verification

- `scripts/creation-draft-safety-check.cjs`: 66 focused cases PASS. Actual source callbacks run with isolated fake dependencies. Coverage includes all five create flows in local/live mode, failed submissions, same-render double taps, picker races, stale responses, dirty-field detection, translated discard, saved bypass and unload cleanup.
- `scripts/edit-profile-safety-check.cjs`: 52 existing cases PASS after the shared-hook changes.
- The new check is registered in the existing `active-app:settings-account-check` command and the local master-scan runner.
- `pnpm rork:check`: TypeScript and Expo lint PASS after the final application edits.

| Chromium fixture run | Viewport | Result |
| --- | --- | --- |
| Full English interaction suite, including all five new draft flows | 390 x 844 | 86/86 PASS |
| Sorani/RTL: five creation drafts and existing profile draft | 360 x 740 | 6/6 PASS |
| English desktop: five creation drafts | 1366 x 900 | 5/5 PASS |

The final matrix contains 97 passing scenario runs. An earlier focused 5/5 English draft run also passed before the full suite. Every new scenario checks clean exit, real discard dialog, cancellation with retained content/media, confirmed exit, and a clean form when reopened. These checks do not assert that the entire underlying page has received visual polish.

Screenshots are stored under `rork-2026-main/expo/.tmp/creation-draft-safety/{language}-{width}x{height}/`. The English mobile story and Sorani mobile service dialogs were opened for visual inspection: controls and dialog text fit these viewports; the story preview remained present. [English story](../rork-2026-main/expo/.tmp/creation-draft-safety/en-390x844/story-discard.png) and [Sorani service](../rork-2026-main/expo/.tmp/creation-draft-safety/ckb-360x740/service-discard.png) are local ignored evidence, not files included automatically in Git.

Normal web export: PASS, with `RORK_WEB_SMOKE_ALLOW_DEMO_ACCESS=false`, `RORK_WEB_SMOKE_ENABLE_E2E_AUTH=false`, and `RORK_WEB_SMOKE_REQUIRE_AUTH=true`. The fixture export was replaced; nothing was deployed.

- Main bundle: `entry-c7f305a899dbd47978a316f58ee439ff.js`
- SHA256: `81AEA4F2F61EA371AD3E68FD952E3B3B9B80AA19D2DA869FD61D9145923D5D05`
- The existing missing Sentry organization/project warning remains an external configuration task; automatic source-map upload was disabled for local verification.

All 71 registered signed-out route checks PASS on this normal artifact, with expected auth boundaries, no captured page exceptions and no document-width overflow. These route checks validate unauthenticated access/rendering, not authenticated provider delivery. `git diff --check` also passes.

Final default local master scan: **77/77 stages PASS**, 34 other registered stages unrun by this runner. Browser checks above ran separately. Evidence: `tmp/master-scan/2026-09-13T00-23-42-322Z-153bcc96/results.json` and its sibling `summary.md`. This includes the new 66-case draft check, existing profile/auth/discussion regressions, translation checks and TypeScript/lint. No remote CI, live database write, real provider delivery or physical-device test is implied.

Browser tests use local fixtures, not live account writes. Their file chooser selects a checked-in fixture image. Any unload acceptance in direct fixture setup is separate from the real in-app cancel/discard interactions being asserted.

## Boundaries And Next Work

- R08 remains partial. These are in-memory drafts, not durable device storage. OS termination, forced close or reload can lose them. Reports, support, onboarding and chat need their own draft/return contracts.
- Physical iOS/Android Back gestures, keyboard/sheet-first behavior, permission dialogs and app-background termination are not established by desktop Chromium mobile viewports.
- UI identity checks do not pin credentials inside every API helper, cancel an already-sent server request or coordinate independent JavaScript runtimes. R01's remaining API/session work stays open.
- **Next bounded package: uncertain publication and safe retry.** Post/story/event/service creation can succeed before a later read/cache step fails. Audit the actual APIs, distinguish failed creation from failed confirmation, and prevent a retry from silently creating a duplicate. Preserve stable media IDs and ownership across upload/retry; do not delete media belonging to a possibly committed item. The question form's existing client-action identity is retained, not proof of universal idempotency.
- The story chooser currently permits multiple attachments while story upload/publication uses only the first. Align the chooser with the existing one-photo story contract and test replacement/removal/limit behavior in that media follow-up; do not silently discard additional selected photos.
- The shared image-picker helper can show its own permission/error alert; returned selection is guarded here, but helper-internal stale alerts remain outside these tests.
- No backend/admin changes, real account mutations, deployment, commit or push. The approved Dating visual redesign is still open.

## Changed Files

- `rork-2026-main/expo/app/create-post.tsx`
- `rork-2026-main/expo/app/create-event.tsx`
- `rork-2026-main/expo/app/create-question.tsx`
- `rork-2026-main/expo/app/create-service-profile.tsx`
- `rork-2026-main/expo/lib/ui/useUnsavedChanges.ts`
- `rork-2026-main/expo/lib/ui/alerts.ts`
- `rork-2026-main/expo/lib/i18n/soraniManual.ts`
- `rork-2026-main/expo/scripts/web-interaction-smoke.cjs`
- `scripts/creation-draft-safety-check.cjs`, `scripts/master-scan-runner.cjs`, root `package.json`

The working tree also contains earlier packages; unrelated changes were preserved.

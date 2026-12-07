# Edit Profile: Account Safety and Unsaved Changes

Date: 2026-09-13. Third bounded package in work package A of the remaining-work plan. Local implementation, not release approval.

## Changes

1. Each account/access-mode transition mounts a fresh profile editor. Delayed photo-picker, save, activation and restart-confirmation callbacks cannot update an abandoned editor.
2. A synchronous action lock prevents double submissions and overlapping save, picker, restart and activation operations. Restart clears the complete editable draft, including the previously missed values, Newroz, green flags and dealbreakers; it does not write to the backend or change locked identity fields.
3. Dirty-state comparison covers all editor values and photo ordering. Background profile refresh no longer replaces an unsaved draft. A pristine form can still refresh.
4. The installed Expo Router `usePreventRemove` guards removal, including the header/back action and bottom navigation. It uses the SDK 57 `expo-router/react-navigation` entry point, not the external React Navigation package. Web reload/close uses the browser's native unload warning. Delete-account navigation uses the same discard confirmation. Cancellation keeps the draft; a successful save exits without a second confirmation. See [Expo's SDK 56+ import migration](https://docs.expo.dev/router/migrate/sdk-55-to-56/).
5. Profile activation pins the initiating credential and verifies the original profile before and after one `user_settings` write. It relies on the existing `202607100038` visibility-sync trigger; no migration was changed or applied. Missing rows, mismatched responses and an absent/ineffective trigger do not produce a success notice.
6. Profile save writes are bound to the initiating account, including checks between each existing multi-table step. A zero-row profile update is not accepted as success. The legacy API path pins its bearer credential and validates the expected account.
7. The editor no longer invokes `updateCurrentUser` after an explicit save/activation. That setter performs another backend write, so the previous use caused duplicate profile writes. The existing query-cache subscription now updates the shared profile state.
8. Profile-photo ownership mismatches fail instead of silently changing the upload owner to the newly signed-in user. Storage, metadata and publication requests use the initiating account's client. An uncertain photo-publication response or failed signing response no longer deletes photos that may already have been committed.
9. Error messages preserve the draft and acknowledge possible partial saves. Raw upload errors are not displayed. New UI phrases have Sorani translations; no backend text or user content is rewritten.
10. The local profile provider now uses the same shared query key as the editor. The browser test exposed two different keys: saves reached local storage, but the active profile and activation button kept showing old values. The shared key fixes the actual state propagation without adding a second visibility state or another backend write.

## Verification

- `node scripts/edit-profile-safety-check.cjs`: **52/52 focused cases pass**. Tests execute source functions/hooks with simulated transports and React/navigation dependencies; they are not native-device tests. Coverage includes the shared profile-cache key and Windows line-ending normalization in translation CSV output.
- The focused suite is registered in the normal settings/account CI chain and the master scan.
- Initial broad run: 72 passes and three failures in outdated import/source-contract fixtures. These fixtures were updated for the pinned-client path; all three pass in the final run. Final default local master scan: **75/75 PASS**, including TypeScript/lint, i18n, account boundaries and media contracts. The runner leaves 34 other stages unrun; the browser checks listed here were executed separately. Evidence: `tmp/master-scan/2026-09-12T22-34-47-857Z-50bf8724/results.json`.
- Fresh fixture web export passes with the SDK 57 router import. **All 81 English interaction scenarios pass** at 390 x 844. The two profile scenarios also pass in Sorani at 360 x 740 and English at 1366 x 900: **85 passing scenario runs** in the final matrix, with no skipped scenarios in the full English run. Earlier focused English retries are not added to this total.
- Browser coverage includes activation/deactivation button text and persisted visibility, saved profile fields, discard cancellation/confirmation, retained saved values, restart/discard, locked identity fields remaining absent and navigation to deletion without deleting an account. Fixtures are isolated/local; no real account is modified. This is Chromium, not native iOS/Android acceptance.
- Fresh dialog screenshots were inspected at all three sizes, along with the preserved Sorani profile. Evidence: `rork-2026-main/expo/.tmp/edit-profile-safety/{en-390x844,ckb-360x740,en-1366x900}/{discard-confirmation,preserved-profile}.png`. The English biography in the Sorani fixture is user content and deliberately remains untranslated.
- `pnpm i18n:check` passes: 3,078 classified active user-visible sources, zero missing translations in the scanned catalog, plus 12 font-contract cases. This does not replace human Sorani proofreading. `git -c core.safecrlf=false diff --check` passes after normalizing CSV cell line endings.
- A subsequent **normal Expo web export passes** with demo/E2E access disabled and required auth enabled. Its **71/71 signed-out route checks pass**, with no reported page exceptions, unexpected auth-boundary failures or horizontal document overflow. This checks the normal artifact after the fixture build, not test-enabled output. The known Sentry organization/project configuration warning remains open.

Normal artifact: `rork-2026-main/expo/dist/_expo/static/js/web/entry-e8e04b01f92778210385d451386e5e7e.js`.
SHA-256: `6e0d6ae1c544b8438ac0675c6e01a3c30c86d5d14de3eca6d18b44b20e081739`.

## Boundaries and Remaining Work

- No backend/admin-account/provider changes, real profile mutations, deployment, commit or push were performed.
- R01 remains partial: ordinary logout, SDK-internal sign-in/sign-out coordination, older callers without an expected-account argument, and independent runtimes still need their own package.
- R08 is implemented only for edit-profile. Post/story/event/question/service/report drafts, native keyboard/sheet-first back handling and navigation from notifications remain open. Browser-history navigation and real reload/close confirmation also need dedicated end-to-end checks; the current browser matrix exercises app navigation, while reload handling has source/hook tests only.
- Drafts are in memory only. OS process termination, uninstall, forced browser termination or ignoring the browser warning can still lose unsaved edits. Durable drafts require a separate privacy/lifecycle policy.
- Profile save still consists of several backend transactions. A lost response may leave a partial save. The editor keeps its draft for retry; this is not an atomic profile-save or cross-device concurrency guarantee.
- Unknown photo commits are retained rather than destructively rolled back. Stable photo-replacement retry IDs, reconciliation across process restarts and retention for abandoned/unlinked photo records remain follow-up work. Existing recovery can distinguish referenced assets/variants, but this package does not prove every remote cleanup scenario.
- Activation/visibility trigger and RLS behavior must be verified against the current staging migration state with a disposable ordinary user. The local tests simulate those contracts; they do not prove deployed parity.
- Physical iOS/Android behavior, live auth/storage delivery, Sorani proofreading, the approved Dating redesign and the other remaining-work items are not closed by this package.

# KurdLove: Authenticated Onboarding Draft Safety

## Scope

Local changes to profile onboarding, its device draft store, Sorani feedback and regression checks. No backend changes, migrations, real account writes, commit, push or publication. This is one completed work package, not whole-app or native acceptance.

## Corrected

1. New profile drafts are tied to the exact backend project, live/local mode and account. The schema, revision, allowed fields, text sizes, interests and paired coordinates are validated. Malformed, foreign and unsupported records stop automatic storage changes instead of being treated as empty.
2. Current web clients use a scoped browser lock, exact previous-value checks and verified write-back. Native operations are serialized within the JS runtime. A completed draft becomes a revision tombstone; queued or stale-tab saves cannot recreate it. Missing web locking fails visibly without blocking completion of the profile.
3. The old user-ID-only record is detected without reading, importing or deleting its contents. The screen explains this in English and Sorani. No unknown environment or identity is silently reassigned.
4. Name, birthday, gender, photos, passwords and tokens are excluded from the new draft payload. Hydration uses the server identity and already saved photos. Temporary file/blob/signed image references are not restored as usable photos. The gallery now explains that newly selected photos must be selected again if the session is closed before finishing.
5. Draft restoration has a five-second screen deadline. Editing begins after restoration or its visible failure; a late response cannot overwrite subsequent edits. Read/write failures preserve existing records, disable further automatic writes for that session and show translated feedback. Initial hydration alone no longer rewrites the draft.
6. Account departure, profile submission and completed saves stop subsequent automatic writes. Reverting to an earlier value while a write is pending still schedules the latest form state. A same-render duplicate submission is blocked.
7. Confirmed profile-save success is kept separate from local cleanup failure. Cleanup is bounded; a failure produces a profile-saved notice instead of inviting a repeated photo/profile mutation. Background list-refresh rejection does not turn the save into an error. Form fields and step navigation are disabled while saving.
8. Automatic and manually entered city lookups check their request identity and account after the final asynchronous lookup. A late result cannot overwrite a newer location request. Restoring a different draft city does not borrow coordinates from the server's previous city.
9. Screenshot review found an English word counter inside the Sorani form. Singular/plural labels now use translations and the shared localized number formatter.

## Evidence

- 45 new isolated cases execute the actual draft module and extracted screen effects/callbacks. Coverage includes web/iOS/Android storage branches, scope isolation, corrupted JSON, unknown fields, two sessions, lost acknowledgements, quota errors, account departure, cleanup timeout, late hydration, autosave ordering and confirmed-save feedback.
- [20 selected final-source scan groups](../tmp/master-scan/2026-09-27T13-35-13-364Z-a0a649ae/results.json) pass; 202 other groups were not run in this selection. Includes TypeScript/lint, translations, secrets/rules, routes/buttons, registration regressions, profile media and account-safety checks.
- [Five final mobile-browser contexts](../tmp/onboarding-draft-final-mobile-2026-09-27/results.json) pass. WebKit 390x844 English/light and Sorani/dark; Chromium 320x568 Sorani/light and 393x851 English/dark; WebKit 844x390 Sorani/light. All four onboarding steps were captured. Corrupt preservation, legacy notice, reload restoration, real cooperating-tab conflicts, localized counters and horizontal fit were checked. All remote requests were intercepted, with zero real writes.
- [Normal web/iOS/Android exports](../tmp/onboarding-draft-final-export-2026-09-27/) pass with demo/E2E flags disabled. These are JS/Hermes bundles, not signed native installations. The existing Sentry organization/project warning remains.
- Normal local preview was checked at `http://127.0.0.1:8100/auth`, including a successful status response and rendered registration controls. The temporary verification browser was closed; the existing preview server remains running.

## Screenshots

- [Sorani local-write conflict at 320 points](../tmp/onboarding-draft-final-mobile-2026-09-27/chromium-320x568-ckb-kurdlove-other-tab-conflict.png).
- [Sorani restored form and corrected word counts, dark theme](../tmp/onboarding-draft-final-mobile-2026-09-27/webkit-390x844-ckb-midnight-restored-finish.png).
- [Dating step in landscape](../tmp/onboarding-draft-final-mobile-2026-09-27/webkit-844x390-ckb-kurdlove-step-dating.png).

## Next Work And Limits

1. Explicit current-draft review/discard and confirmed-account-deletion cleanup are now addressed in the [follow-up package](kurdlove-onboarding-draft-cleanup-2026-09-27.md). Retention for sensitive profile fields and tombstones still needs definition. Neither package adds encryption to AsyncStorage or automatically deletes unproven legacy data.
2. Registration and onboarding legacy/damaged records still need a separate, explicit recovery/discard flow. Preserve them until ownership and the user's chosen action are established; do not automatically import unknown identity, consent or photos.
3. Validate actual server save/photo failure boundaries and account switching in staging. Browser fixtures prove client behavior, not real Supabase authorization or mutation success. Already-dispatched native storage writes cannot be cancelled; their captured key remains the original account's key.
4. Complete physical iOS/Android checks for process death, storage pressure, keyboards, system text sizes, screen readers, permissions and photo-library lifetime. Browser WebKit/Chromium and exported Hermes bundles do not replace these checks.
5. Continue the broader three-part plan: remaining mobile polish, media ownership/reconciliation, admin workflows, provider integration, final legal content and monitoring configuration. Nothing in this report is a launch approval.

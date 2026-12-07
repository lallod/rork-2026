# A04 delivery: profile and onboarding image ownership

Date: 2026-09-28. This is delivery evidence, not a separate plan.
Remaining work is governed only by [PLAN.md](../PLAN.md), task A04.

## Scope and reproduced fault

Only the image handoff in `edit-profile.tsx` and `onboarding-profile.tsx` was
changed. Before the correction, both actual picker callbacks left a newly prepared
private image unreleased after leaving the form. Both baseline probes failed:
[baseline](verification/profile-form-image-baseline-2026-09-28.json).

Git base is `69f658380854e2dad909d1345e044c22c5ed9fb8`. The working tree already
contains extensive prior changes; it is not a frozen release candidate.
[Source identity](verification/profile-form-image-source-2026-09-28.json) records
the delivered source/test hashes and unchanged shared browser-fixture sources.

## Delivered behavior

- Both forms pass an explicit image lease to the picker and hand successfully
  selected images to the existing account-scoped preview owner.
- Committed removal, abandoned forms, late results and excess picker output release
  only newly owned scratch. Original photos, existing server URLs and unknown old
  local references are never claimed for deletion.
- Profile submission holds a separate reader until upload and profile writing
  settle. Leaving the screen or changing accounts cannot remove its source early.
- Failed uploads retain the selected photos for retry while the form remains.
  The editor keeps its existing transition to remote URLs after confirmed upload;
  onboarding retains its current selections until completion/departure.
- Before profile persistence, exact source references still present in the payload
  are preserved. This protects local profile photos/avatar even when a write commits
  but its acknowledgement fails. Remote URL preservation is a no-op for local scratch.
- The existing editor restart confirmation releases discarded new previews only
  after the cleared selection is committed. It does not delete the saved profile.
- Onboarding autosave still excludes photos and avatar. Its existing restored photo
  source is the server profile, not temporary picker output; no persistent image
  draft was removed or introduced.

No layout, visible text, backend, authentication policy, upload journal, database
or deployment changed. The single administrator and MFA are untouched. No commit
or push was requested or performed. Existing upload compensation is unchanged.

## Verification

| Check | Result |
| --- | --- |
| New profile/onboarding ownership tests | 39/39 |
| Existing edit-profile safety | 52/52 |
| Existing authentication mutation safety | 63/63 |
| Existing onboarding draft safety | 45/45 |
| Existing onboarding draft repair | 50/50 |
| Existing profile image lifecycle | 70/70 |
| Shared form image ownership | 32/32 |
| Active-app media upload integrity | PASS |
| TypeScript and Expo lint | PASS; 0 errors, same 2 known warnings |
| Locked-plan governance | PASS; 128 links, unchanged scope |
| Plan-governance regression tests | 23/23 |
| Scoped tracked diff whitespace check | PASS |

[Detailed results](verification/profile-form-image-ownership-2026-09-28.json)
exercise current AST-extracted form callbacks and the real lease/draft owner with
isolated picker, upload and profile boundaries. Local persistence cases run the
actual `localCurrentUser.ts` save/read functions against isolated in-memory storage,
including a committed write followed by an acknowledgement failure. No live data
or user storage is modified by these tests.

The first typecheck detected the optional onboarding avatar type at the new
preservation call. The call now explicitly excludes an absent avatar; the focused
suite and complete app type/lint check were rerun successfully.

React review confirmed unconditional hooks, account-scoped owner identity,
callback dependencies and side-effect-free functional photo state updates.
No UI changed, so no new visual screenshots or dev server were needed.

Existing [Chromium/WebKit resource evidence](verification/composer-image-browser-2026-09-28.json)
is reused, not claimed as a new run or as profile-screen coverage. SHA256 comparison
confirmed the shared hook, draft owner, lease, picker and browser fixture are
identical to the [previous tested source identity](verification/composer-image-source-2026-09-28.json).
This covers their React StrictMode and real blob-image lifecycle; the new tests
cover the profile-specific wiring and persistence boundaries.

## Boundaries retained

- The known `OnboardingDraftCleanup.tsx:32` and `RegistrationDraftCleanup.tsx:35`
  warnings remain B06. This change introduced no additional lint warnings.
- Actual native permission dialogs, camera/library behavior, process death and
  memory-pressure behavior remain physical T08/T19/T20 evidence.
- Retaining a blob URL does not make it durable across browser restarts.
- Unknown ownership and uncertain durable references are intentionally retained;
  final deletion after the last durable/shared reference remains A04 work.
- Event, service and the separate direct-story forms are outside this delivery.
  Previously completed image work is not reopened.

No general app scan, live backend test or physical-mobile approval is claimed.

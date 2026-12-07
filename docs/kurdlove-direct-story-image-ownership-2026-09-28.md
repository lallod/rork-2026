# A04 delivery: direct-story image ownership

Date: 2026-09-28. Delivery evidence only; [PLAN.md](../PLAN.md) remains the only plan.

## Scope and baseline

This delivery connects the existing direct-story picker and publication attempt
to the existing picked-image lifetime owner. Both camera and library probes
reproduced unreleased private picker output after departure before the change:
[baseline](verification/direct-story-image-baseline-2026-09-28.json).

Git base remains `69f658380854e2dad909d1345e044c22c5ed9fb8`. The working tree contains
extensive prior work and is not a frozen release candidate.
[Source identity](verification/direct-story-image-source-2026-09-28.json) records
the delivered source and fixture hashes, including shared implementations.

## Delivered behavior

- Both camera and library acquire ownership before waiting for a picker result.
  Cancelled, thrown, late and extra results release their private scratch.
- The selected image belongs to its account-scoped attempt. A pending upload or
  publication retains a separate reader until its operation settles, even when
  the account changes or the hook unmounts.
- Warm retry uses the same photo and attempt identity. An unavailable attempt
  keeps its selected image until explicit recovery removal or departure.
- Confirmed remote publication clears the selected scratch after its last reader.
  Successful recovery removal clears only the matching attempt. Failed removal
  retains the photo; busy operations reject conflicting picker/recovery actions.
- Local publication preserves its exact image URL before writing. Legacy URL-based
  publication also preserves the actual reference before an uncertain write.
  A lost acknowledgement cannot cause that referenced image to be released.
- Asset-ID publication does not preserve an unused local picker image forever.
  Originals, unknown restored images and remote resources are not deleted.
- Resuming an ID-only journal does not claim ownership of an old file. The
  durable journal remains unchanged: IDs and timestamps only, no new local URI,
  image content, signed URL or credential field.

Only direct-story client ownership and its tests changed. No visible UI, copy,
backend, schema, policy, administrator, MFA or deployment was changed. No commit
or push was performed, and no user-storage directory was scanned or cleaned.

## Verification

| Check | Result |
| --- | --- |
| New direct-story ownership tests | 46/46 |
| Existing direct-story recovery | 42/42 |
| Existing story publication journal | 59/59 |
| Existing story upload recovery | 38/38 |
| Existing story recovery help | 19/19 |
| Existing story account deletion | 31/31 |
| Shared picked-image ownership | 63/63 |
| Shared form ownership | 32/32 |
| Native media lifecycle, isolated runtime | 75/75 |
| Active-app media upload integrity | PASS |
| TypeScript and Expo lint | PASS; 0 errors, same 2 known warnings |
| Scoped tracked diff whitespace check | PASS |
| Locked-plan governance | PASS; 134 links, unchanged scope; 23/23 regression tests |

[Detailed results](verification/direct-story-image-ownership-2026-09-28.json)
execute the actual hook, publication module, lease and draft owner. A small hook
harness commits effects, handles scope replacement/unmount and replays effect
cleanup/setup. Picker, navigation, storage and server boundaries are isolated;
release observations are calls to the cleanup boundary, not physical filesystem
deletion measurements. A separate case executes the real web cleanup guard to
verify that remote URLs cannot be revoked.

The cases cover camera/library, cancellation, thrown picker results, success,
deferred operations, account changes, unmount, effect replay, retry, lost write
acknowledgements, recovery removal failure, ID-only restoration, original paths,
excess selection and preservation before a write. The existing journal/upload
suites separately retain their storage/recovery and payload-privacy assertions.

The hook fixture used by the existing recovery tests now executes the real image
owner hook and lease instead of leaving the new imports untested. Existing
recovery behavior passed with that expanded fixture. One type error introduced
during implementation was corrected before the successful final type/lint run.

Existing [Chromium/WebKit resource evidence](verification/composer-image-browser-2026-09-28.json)
is reused, not a new browser run or direct-story-screen test. Hash comparison
confirms the owner hook, draft, lease, picker and browser fixture are unchanged.
No visual layout changed, so no new app screenshots or dev server were needed.

## Boundaries retained

- No physical iOS/Android test, live Supabase write or process-death acceptance
  occurred. Permissions and real resource limits remain T08/T19/T20.
- Preserving a local web blob does not make it durable across browser restart.
  This change does not introduce a new local persistence guarantee.
- Existing durable story recovery uses uploaded asset IDs. If the process stops
  before upload completes, its existing rechoose-photo outcome remains unchanged.
- Uncertain/durable references are preserved conservatively. Cleanup after the
  last durable/shared reference is removed remains the explicit A04 remainder.
- Previously completed image consumers are not reopened. The same two unrelated
  cleanup-hook lint warnings remain under B06.

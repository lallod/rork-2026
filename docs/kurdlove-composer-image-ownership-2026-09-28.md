# A04 delivery: composer image ownership

Date: 2026-09-28. This is delivery evidence, not another plan.
The only remaining-work authority is [PLAN.md](../PLAN.md), task A04.

## Scope and reproduced fault

Only the `create-post.tsx` composer (posts and its story mode) and its image handoff
were changed. Two callback probes reproduced retained private picker/camera output
after abandoning the composer. Both failed before the correction:
[baseline](verification/composer-image-ownership-baseline-2026-09-28.json).

The existing working tree already contained many changes. Git base remains
`69f658380854e2dad909d1345e044c22c5ed9fb8`; this is not a frozen release candidate.
[Source identity](verification/composer-image-source-2026-09-28.json) records hashes
of the precise delivered sources and test files.

## Delivered behavior

- Both library and camera pass an explicit image lease to the existing picker.
- The composer holds preview references until removal is committed or the form
  leaves. Rejected, late and over-limit results are released; original images and
  unknown/restored paths are not adopted for deletion.
- Publishing retains a separate image reader through upload, publication and
  response handling. Leaving or changing accounts cannot delete an active reader's
  source. Retryable/uncertain attempts keep their previews while the form remains.
- Before a local post/story write, the retained reader preserves exactly the URI
  being persisted. The first image is the existing local post format; extra selected
  images are not falsely considered saved. This does not add local multi-photo posts.
- Preservation happens before the write, not after its acknowledgement. A write
  that committed but lost its response therefore does not lose its image.
- Supabase publication still uses asset IDs; uploaded scratch can be released after
  the composer and its readers finish. The legacy API path conservatively protects
  any original local reference it passes to publication instead of a remote result.
- The shared reader now has a narrowly scoped `preserve(references)` method that
  works while its preview owner has left. It cannot claim unknown images and does
  not turn preservation back off.

No layout, visible text, backend, database, authentication policy, publication
contract or deployment was changed. Existing retry IDs and upload-cache behavior
are retained. No commit or push was requested or performed.

## Verification

| Check | Result |
| --- | --- |
| New composer ownership callback/lifecycle tests | 39/39 |
| Existing creation draft safety | 67/67 |
| Existing publication confirmation | 62/62 |
| Existing composer upload recovery | 55/55 |
| Shared form image ownership regressions | 32/32 |
| Shared picked-image ownership regressions | 63/63 |
| Active-app media upload integrity | PASS |
| TypeScript and Expo lint | 0 errors; same 2 known warnings |
| Locked-plan governance | PASS; 125 links, unchanged scope |
| Plan-governance regression tests | 23/23 |
| Scoped tracked diff whitespace check | PASS |

[Detailed composer results](verification/composer-image-ownership-2026-09-28.json)
exercise extracted current UI callbacks and real lease/draft implementations. The
local persistence cases execute the actual `localFeed.ts` functions with isolated
in-memory storage, including a committed write followed by a thrown acknowledgement.
They do not write to user storage or the live service.

[Chromium/WebKit results](verification/composer-image-browser-2026-09-28.json)
exercise the actual shared React hook and lease with real decodable blob images,
StrictMode replay, replacement/removal, late handoff, account scope replacement,
durable preservation after owner departure, pixel inspection and exact last-reader
release. Both engines passed, with no page errors or external requests. The sandbox
blocked esbuild spawning (`EPERM`); the same network-isolated test was rerun with
approved process permissions. No dev server was needed for this fixture.

The [Chromium image](verification/composer-image-chromium-2026-09-28.png) and
[WebKit image](verification/composer-image-webkit-2026-09-28.png) show controlled
resource fixtures, not app-screen or physical-phone UI approval.

## Boundaries retained

- Existing `OnboardingDraftCleanup.tsx:32` and `RegistrationDraftCleanup.tsx:35`
  hook warnings remain B06; no new lint warning was introduced.
- This does not establish native camera behavior, process-death durability, memory
  pressure limits, or photo-library permissions on a physical device (T08/T19/T20).
- Preserving a web blob URL does not make it persistent across browser restarts;
  no new cross-process draft persistence is claimed.
- Final deletion of an image with durable/shared references remains the explicit
  A04 remainder. Unknown ownership and uncertain writes are conservatively retained.
- Profile/onboarding, event/service forms and the separate direct-story flow are
  not delivered by this change. Completed report/verification/chat work is retained.

Only the named image-ownership boundary was tested. No new general app scan or
new physical/staging acceptance was performed.

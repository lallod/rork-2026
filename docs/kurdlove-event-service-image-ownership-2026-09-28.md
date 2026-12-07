# A04 delivery: event and service form image ownership

Date: 2026-09-28. Delivery evidence only; [PLAN.md](../PLAN.md) remains the only plan.

## Scope and baseline

This change connects `create-event.tsx` and `create-service-profile.tsx` to the
existing picked-image lifetime owner. Before the change, abandoning the event
cover or any of the service logo/cover/gallery selections left newly prepared
private picker output unreleased. All four baseline probes failed:
[baseline](verification/event-service-image-baseline-2026-09-28.json).

Git base remains `69f658380854e2dad909d1345e044c22c5ed9fb8`. The working tree has
extensive pre-existing changes and is not a frozen release candidate.
[Source identity](verification/event-service-image-source-2026-09-28.json) records
hashes of the delivered sources, fixtures and relevant existing implementations.

## Delivered behavior

- Picker output has an explicit owner before the asynchronous selection begins.
  Late, rejected, unused and over-limit output is released without adopting
  originals, pasted URLs or unknown restored files for deletion.
- Previews retain their selected images until a removal/replacement is committed
  or the form leaves. Service logo, cover and gallery are observed together, so a
  shared selected image remains available while any slot still displays it.
- Submitting retains separate readers for every selected source, including service
  gallery images queued behind the first upload. Account departure cannot release
  those sources before the pending operation settles.
- Upload/publication failures retain the mounted draft for retry. Existing upload
  attempt identities, cached assets, account guards and publication behavior remain.
- Local service persistence preserves exactly its logo, cover and gallery before
  the write. A committed write with a lost acknowledgement cannot lose its image
  references when the screen is later closed.
- Local events keep their existing durable cover conversion and recovery journal.
  If conversion returns a new durable file/data URI, only the picker scratch is
  released. If it returns the same owned reference, that reference is preserved
  before the recovery journal write, including uncertain writes.
- Legacy publication conservatively preserves original local references actually
  sent as URLs. Supabase asset-ID references do not pin unused picker scratch.
- Independent picker roots claiming the same path remain conservatively preserved;
  the form cannot establish exclusive ownership of such a path.

No visual layout, visible text, backend, schema, policy, administrator, MFA,
publication contract or deployment changed. No commit or push was performed.
No storage directory was scanned or recursively cleaned.

## Verification

| Check | Result |
| --- | --- |
| New event/service ownership tests | 66/66 |
| Existing creation draft safety | 67/67 |
| Existing publication confirmation | 62/62 |
| Existing event/service upload recovery | 96/96 |
| Existing local event cover handling | 34/34 |
| Existing native event cover handling (isolated runtime) | 37/37 |
| Existing local event recovery | 80/80 |
| Existing composer ownership using the updated shared fixture | 39/39 |
| Shared form ownership | 32/32 |
| Active-app media upload integrity | PASS |
| TypeScript and Expo lint | PASS; 0 errors, same 2 known warnings |
| Scoped tracked diff whitespace check | PASS |
| Locked-plan governance | PASS; 131 links, unchanged scope |
| Plan-governance regression tests | 23/23 |

[Detailed ownership results](verification/event-service-image-ownership-2026-09-28.json)
run the actual current form callbacks and real lease/draft implementations with
isolated picker/upload boundaries. They cover replacement/removal, account changes,
inactive owners, cancellation, exceptions, capacity limits, double submission,
deferred reads, retries, shared slots and uncertain writes.

Local service cases use the actual `localServices.ts` persistence and reload code
with in-memory storage. Local event cases use actual recovery/event storage; the
native case also executes `localEventCover.native.ts` against an isolated file
adapter. It proves the durable result remains after scratch release and journal
cleanup. The web ownership case supplies a known converted data URI; conversion
itself is covered by the existing 34-case local-cover suite.

The upload-recovery suite initially stopped at an outdated test import boundary:
its translation-only assertions had not declared the newer formatter import.
The fixture now declares that boundary with throwing stubs, matching the existing
translation-test pattern; unexpected formatter use would fail. No production
language code changed. The complete 96-case suite then passed.

React review checked unconditional hooks, account-scoped ownership, callback
dependencies and pure functional gallery updates. There is no new visual change,
so no new app screenshots or dev server were needed.

Existing [Chromium/WebKit resource evidence](verification/composer-image-browser-2026-09-28.json)
is reused, not claimed as a new run or event/service-screen coverage. Hashes confirm
the shared hook, draft owner, lease, picker and browser fixture match the
[previous tested sources](verification/composer-image-source-2026-09-28.json).

## Boundaries retained

- The two known cleanup-hook warnings remain B06. No new lint warning was added.
- Native filesystem adapters in tests are isolated, not a physical iOS/Android run.
  System permissions, process death and real resource limits remain T08/T19/T20.
- A preserved web blob URL is not made durable across a browser restart. This does
  not change local service storage format or claim new process-death guarantees.
- Unknown ownership, uncertain writes and durable event files are not deleted.
  Final cleanup after the last durable/shared reference remains explicit A04 work.
- Separate direct-story image ownership is still open. Completed profile,
  onboarding, composer, report, verification and chat work is not reopened.

No live backend requests, user-storage writes, full scan or physical acceptance
were performed by this delivery.

# A04 delivery: ownership and collection of draft-only native event covers

Date: 2026-09-28. Delivery evidence, not a new plan. [PLAN.md](../PLAN.md) remains
the only work queue. No completed screen, design or language audit was reopened.

## Delivered boundary

The previous delivery deliberately retained every final JPG. This delivery adds
an opt-in lifecycle for newly created final files which have never been handed
to a durable store. It does not enable collection of published/shared images.
No new pre-change baseline run is claimed for this remaining implementation.

- Only a fresh, absent target is enrolled using an empty `.managed` marker.
  Older/unmarked finals are never retrospectively considered unused.
- File preparation, ownership markers, durable handoff and final collection use
  the existing exclusive native storage guard with a dedicated media key.
  Ownership lasts until the underlying operation settles, not its caller timeout.
- Each draft and displayed preview has its own opaque empty `.ref` marker.
  Replacing, closing or leaving a draft releases only that draft's claims.
  Stale renders cannot release a newly handed-off file.
- The preview acquires a claim before mounting the image. It retains the claim
  until both the image is removed and loading has settled. A late callback belongs
  to the old reader; changing the URI mounts a separate image instance.
  A cancelled acquisition that never displayed can release immediately.
- If no native completion arrives, the unknown reader claim stays in place.
  Failed release is retryable only from the runtime that owns the settled claim;
  another runtime does not infer abandonment from age.
- Event-list and recovery writes preserve a `.durable` marker before touching
  their stores. The original per-store queue order is retained. Failed or uncertain
  storage never causes an image to be deleted as though publication had not run.
- Callers without an explicit draft handoff conservatively preserve enrolled
  finals. Existing web inline/remote images keep their previous behavior.
- Final collection requires the current owner/project directory, the existing
  seven-day age rule, valid timestamps, exact managed filename, known enrollment,
  no remaining claim/unknown sibling, no durable marker, and safe reference reads.
  Only the exact eligible JPG and its empty enrollment marker are removed.
- Store reads occur before acquiring the media guard. Durable markers precede
  new writes, preventing deletion from a stale preliminary snapshot without
  creating a store-queue/media-guard deadlock.

Original picker files, foreign scopes, uncertain metadata, unknown markers and
durable images are retained. Existing scratch-writer protections remain in place.
No backend, event/recovery payload schema, administrator, MFA, visible wording
or design changes.

## Verification

The working tree is dirty and is not a frozen candidate. The Git base remains
`69f658380854e2dad909d1345e044c22c5ed9fb8`.
[Source identities](verification/event-final-draft-source-2026-09-28.json) and
[detailed results](verification/event-final-draft-ownership-2026-09-28.json)
record the tested boundary.

| Check | Result |
| --- | --- |
| New final-draft ownership suite | 40/40 |
| Native cover preparation | 37/37 |
| Native cover cleanup | 43/43 |
| Native scratch-writer ownership | 26/26 |
| Event/reference storage coordination | 92/92 |
| Local event storage | 155/155 |
| Event recovery | 80/80 |
| Event publication | 28/28 |
| Event account deletion | 51/51 |
| Event/service image handoff | 66/66 |
| Web event cover handling | 34/34 |
| Creation draft safety | 67/67 |
| TypeScript and Expo lint | PASS, 0 errors; same 2 existing warnings |
| Scoped tracked whitespace check | PASS |
| Locked-plan governance | PASS; 143 links, unchanged scope; 23/23 tests |

The new suite covers independent simulated runtimes, shared bytes, last-reader
release, delayed callbacks, failed/lost deletion acknowledgements, failed durable
markers, failed/uncertain store writes, legacy callers, account boundaries, age
limits, stale render versions and the actual create-event submission callback.
The native filesystem is an isolated test adapter, not an iOS/Android filesystem.

The actual preview component and draft hook also pass in Chromium and WebKit
under React StrictMode: replacement, removal, late native completion, late acquire,
failed acquire, account change, remote-image bypass and unmount. Both have zero
outstanding fixture claims, duplicate releases, page errors or external requests.
The rendered test bitmap is nonblank; screenshots are at
`.tmp/event-final-draft/chromium-preview.png` and
`.tmp/event-final-draft/webkit-preview.png`. File claims and native decoder
callbacks are simulated in this React test. This is not native device acceptance
or a fresh full-screen design review. The initial browser attempt was blocked by
the sandbox's child-process restriction; the bounded local rerun succeeded.

## Remaining limits

**A04 remains partly delivered.** Draft-only final-file ownership and collection
are now implemented. A `.durable` marker is deliberately not cleared after event
removal, recovery discard or account removal in this delivery. A cover can still
be read by an open event view or referenced by a shared chat message. Releasing
durable ownership therefore requires proof across these existing consumers,
not just absence from one store. That is the remaining A04 boundary.

Unknown/legacy files, unacknowledged readers and process-death guard directories
remain conservatively protected. Automatic stale-lock removal is not claimed.
Actual native process/resource behavior remains T08/T19/T20. Existing B06 lint
warnings and the C04 package-integrity EPERM are unchanged; the broad package
scan was not rerun. No physical mobile test, staging action, deployment, commit
or push was performed.

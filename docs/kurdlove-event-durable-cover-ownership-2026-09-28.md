# A04 delivery: last durable reference to native event covers

Date: 2026-09-28. Delivery evidence, not a new plan.
[PLAN.md](../PLAN.md) remains the only work queue. Completed screen, design,
language and backend work was not rescanned.

## Delivered boundary

This closes the named local A04 remainder from the
[draft-only delivery](kurdlove-event-final-draft-ownership-2026-09-28.md).
New tracked final covers can now become eligible for collection after the last
stored reference and active reader are released. There is no new blanket purge.

- A native storage adapter is attached only to the existing local event,
  encrypted event recovery, local message, chat draft and message outbox stores.
  AsyncStorage is not globally patched. Web keeps its existing storage behavior.
- Before a storage mutation, every canonical managed cover receives an empty
  per-store marker. Its suffix is a SHA-256 identity of the storage key, not
  message text, personal data or an authentication token.
- The media guard stays held through the actual storage operation and readback.
  Only exact, confirmed stored content allows obsolete markers belonging to that
  one store to be removed. Same-key calls keep their invocation order, including
  while asynchronous hashing is pending.
- Failed/unconfirmed writes retain old and new references. A later confirmed
  mutation of the same store can reconcile them. Cleanup failure does not turn a
  successful save into failure. Existing callers retain their lost-acknowledgement
  reconciliation and error behavior.
- Structured traversal finds references inside nested serialized chat scopes,
  drafts and recovery copies, including supported draft-key scopes. Malformed
  input cannot prove that old references disappeared. Traversal is bounded;
  exceeding the bound fails before changing the store.
- Encrypted recovery supplies explicit references before storing ciphertext.
  Plaintext recovery content is not added to AsyncStorage.
- Event list/detail readers already using Avatar, search result images, chat
  shared previews and chat image attachments use the ownership-aware preview.
  It acquires protection before mounting a managed image and releases it only
  after removal and load/error completion. Existing size, fit, transition and
  blur props are preserved. Remote/non-managed images do not acquire a claim.
- Marker reconciliation visits only canonical cover directories and exact
  store-specific filenames. Image deletion remains in the existing collector:
  current owner/project, enrolled file, valid metadata, seven-day minimum age,
  no stored/reader/unknown claim, and safe event/recovery reference reads.
- Current durable reference snapshots are no longer permanent in-memory pins.
  Unexpected scratch references retain the previous conservative pinning rule.
  A file already collected cannot be written back as a new broken managed URI.

Previous permanent `.durable` markers and unmarked legacy files remain protected.
They are not retrospectively enrolled or declared unused. Failed or unknown
reader releases and process-death guard directories are also retained. A stale
in-memory URL is not proof of ownership; it must acquire protection before
reading or saving. Account/project policy and existing payload schemas are
unchanged. No administrator, MFA, backend, visible wording or layout change.

## Verification

The tested working tree is dirty; it is not a frozen release candidate.
Git base: `69f658380854e2dad909d1345e044c22c5ed9fb8`.
[Source identities](verification/event-durable-cover-source-2026-09-28.json)
and [test results](verification/event-durable-cover-ownership-2026-09-28.json)
record this delivery.

| Check | Result |
| --- | --- |
| New durable cover ownership/integration | 26/26 |
| Final draft and reader ownership | 40/40 |
| Native preparation / cleanup / scratch writer | 37/37, 43/43, 26/26 |
| Event reference coordination / storage | 92/92, 155/155 |
| Event recovery / publication / account deletion | 80/80, 28/28, 51/51 |
| Event/service image handoff / web cover / creation drafts | 66/66, 34/34, 67/67 |
| Chat draft persistence / deletion / repair | 27/27, 42/42, 38/38 |
| Chat draft project scope / copy management | 37/37, 40/40 |
| Outbox project scope / deletion / recovery | 39/39, 67/67, 38/38 |
| Local chat storage / request storage / coordination / restart | 57/57, 70/70, 33/33, 32/32 |
| TypeScript and Expo lint | PASS, 0 errors; same 2 existing warnings |
| Actual React preview/hook in Chromium and WebKit | PASS in both |

The new suite runs the actual native adapter and ownership code with a simulated
filesystem/storage boundary. It includes two events sharing a file, encrypted
iOS/Android recovery paths, event-to-outbox-to-thread handoff, actual chat-draft
account cleanup, nested copies, an open reader after store removal, before/after
write failures, unreadable readback, unknown markers, delayed writes, cleanup
failure and same-key order. The thread handoff test removes its final thread
record through the adapter; it is not an end-to-end thread-deletion UI test.

Older isolated store tests deliberately use the actual web passthrough adapter,
keeping their original storage boundary. They do not substitute for the new
native adapter integration tests. The final-draft suite now expects releasable
per-store claims for new event/recovery writes; its legacy durable-marker
protection checks remain. This supersedes only the previous delivery's
permanent-handoff assumption, not earlier unrelated evidence.

The browser harness mounts the actual React preview and draft hook under
StrictMode at 390 x 700. File leases and native decoder callbacks are simulated.
Both engines pass replacement, late completion/acquisition, failed acquisition,
account change, remote bypass, unchanged presentation props and nonblank bitmap
checks. No page errors, external requests, outstanding fixture claims or duplicate
releases remain. Screenshots: `.tmp/event-final-draft/chromium-preview.png` and
`.tmp/event-final-draft/webkit-preview.png`. This is component regression evidence,
not a new whole-screen design audit or proof of native blur/decoder behavior.

No new pre-change baseline defect count is claimed for this implementation.
The final malformed-root cases were added during the bounded code review.

## Plan disposition

The known local A04 implementation remainder is delivered. Physical filesystem,
process interruption, OS/resource limits and real decoding remain T08/T19/T20.
Retention decisions for unknown legacy data remain A05/H01; they are not a new
automatic expiry feature or a reason to reopen the completed image screens.
The next active plan item is A05, using its existing delivered evidence.

The two pre-existing B06 lint warnings and the known C04 package scan access
failure are unchanged. No full package scan, physical mobile test, staging
operation, deployment, commit or push was performed.

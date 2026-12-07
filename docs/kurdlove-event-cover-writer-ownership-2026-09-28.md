# A04 delivery: cross-runtime event-cover writer protection

Date: 2026-09-28. Delivery evidence only. [PLAN.md](../PLAN.md) remains the only plan.

## Reproduced issue and scope

The current A04 remainder concerns ownership of shared final images. Inspection
of that boundary identified a concrete prerequisite defect: native event-cover
cleanup used only in-memory writer counters. A second runtime could delete an
old `.part` file while the first runtime was still moving/verifying it. A caller
timeout did not stop the underlying native operation, so it had the same risk.
Both [baseline cases](verification/event-cover-writer-baseline-2026-09-28.json)
failed before the correction.

The previous [event/service delivery](kurdlove-event-service-image-ownership-2026-09-28.md)
remains valid for picker/form handoff. This reproduced defect reopens only the
native scratch-cleanup ownership assumption. The earlier native cleanup suite
covered same-runtime guards, not this two-runtime writer. No other completed
consumer or broad scan was restarted.

Git base remains `69f658380854e2dad909d1345e044c22c5ed9fb8`. The dirty working tree
is not a frozen candidate. [Source hashes](verification/event-cover-writer-source-2026-09-28.json)
identify the delivered implementation and tests.

## Delivered behavior

- Before creating an exact UUID-named scratch file, the writer creates an empty
  sibling `.active` ownership marker in its existing owner/project directory.
- Cleanup preserves scratch with an active marker, regardless of marker age.
  It does not infer that a timeout, clock advance or new runtime ended the writer.
- The underlying native operation, not the timed-out caller, owns marker release.
  Ambiguous scratch creation retains the marker and does not delete an
  unacknowledged file.
- If the operation settles but its scratch deletion fails, it first records an
  empty `.released` receipt, then attempts to remove its active marker. Failure
  to record completion leaves the active marker intact.
- Deferred cleanup requires both a proven absent active marker and a proven
  present completion receipt for that exact scratch UUID. The existing seven-day
  scratch age, owner/project, reference and path restrictions remain in force.
- Old unmarked scratch is now conservatively retained. An absent marker is not
  proof of abandonment by a legacy runtime. An active marker wins if both
  active/completion markers exist after an interrupted transition.
- Marker metadata uses `File.info()` with exact URI and boolean checks. Unknown,
  mismatched or inaccessible metadata cannot authorize deletion. The installed
  Expo iOS/Android source was inspected: `info()` validates read permission,
  whereas the convenience `exists` property can return false on denied access.
- Cleanup removes only the proven settled scratch and its exact receipt. It
  never deletes a directory, source photo, final JPG or another writer's marker.
  Metadata cleanup failure is reported as incomplete and does not undo a save.

No UI, wording, backend, event/recovery storage format, administrator or MFA was
changed. Markers contain no profile, event, token or image payload. There was no
deployment, commit, push, user-data cleanup or storage scan on the user's device.

## Verification

| Check | Result |
| --- | --- |
| New writer-ownership cases | 26/26 |
| Existing native cover preparation | 37/37 |
| Existing native cover cleanup | 43/43 |
| Existing event/service image ownership | 66/66 |
| Existing web/local cover conversion | 34/34 |
| Existing local event recovery | 80/80 |
| TypeScript and Expo lint | PASS; 0 errors, same 2 known warnings |
| Scoped tracked whitespace check | PASS |
| Locked-plan governance | PASS; 137 links, unchanged scope; 23/23 regression tests |

[Detailed cases](verification/event-cover-writer-ownership-2026-09-28.json)
load the actual native cover module twice with a shared isolated filesystem.
They cover suspended writers, timeout/account departure, identical-image races,
creation ambiguity, failed writes/moves/deletion, completion receipts, unknown
legacy scratch, metadata failures and preservation of shared final bytes.
Existing cleanup fixtures now seed completion receipts for known settled scratch;
they no longer treat an arbitrary old unmarked file as proven disposable.

This is isolated source execution, not a real multi-process iOS/Android test.
No browser run is claimed for this native-only correction. Existing visual and
web evidence remains unchanged; there is no layout change to photograph.

## Remaining boundary

This correction does **not** finish A04 or enable final-image deletion. Final
JPG files still remain protected: their last durable reference is not yet proven
across mounted drafts, persisted events, recovery journals and other runtimes.
That existing A04 remainder still needs a coordinated reference protocol before
any final-file deletion is safe. No new task ID or parallel plan was created.

A marker left by process death cannot be safely expired from age alone. It is
retained rather than guessing ownership. Actual process death, native filesystem
behavior and resource limits remain T08/T19/T20; unrelated lint warnings remain
B06. These boundaries are not marked passed by the local test counts.

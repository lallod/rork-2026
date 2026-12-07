# A04 delivery: preserve durable event-cover references during concurrent storage

Date: 2026-09-28. Delivery evidence only. [PLAN.md](../PLAN.md) is the only plan.

## Reproduced defect

The remaining A04 final-image boundary depends on accurate event and recovery
references. Both stores serialized work only within one JavaScript runtime.
Two independent runtimes could read the same old event list, successfully save
different events, and overwrite each other's durable cover reference. A delayed
recovery discard could similarly erase a newly retained draft. Native recovery
encryption did not serialize the associated key and payload operations either.

[Baseline evidence](verification/event-reference-baseline-2026-09-28.json)
records twelve failed expectations across web/iOS/Android adapters and a separate
reproduction: two successful event writes left only the first cover reference.
These are four scenarios in three simulated platform configurations, not twelve
independent product defects. No user data was used or changed.

This reopens only the previous same-runtime storage concurrency assumption. It
does not reopen completed picker, form, image-conversion or recovery UI work.
The existing storage formats, validation, account bindings and encrypted recovery
remain intact. There is no change to Supabase or any other backend.

## Delivered boundary

- All event-list operations and all per-account recovery operations acquire an
  exclusive storage guard in addition to the existing in-runtime queues.
- The legacy event list is globally keyed, so its lock is global too. Recovery
  locks use the existing project/account-derived storage key. Unrelated recovery
  accounts do not block each other. No data migration is performed.
- Web uses non-waiting Web Locks. Missing lock support fails closed; competing
  operations do not run or falsely return an empty reference list.
- Native uses exclusive directory creation with intermediate creation,
  idempotency and overwrite all disabled for acquisition. Only the common parent
  is created idempotently. No existence-check/write race is used as the lock.
- A successful acquisition creates an opaque, empty ownership marker. Ownership
  lasts through the actual awaited read/write/key operation, not the lifetime of
  its caller. Stopping waiting does not release another runtime's operation.
- Release verifies the exact directory and its single empty ownership marker.
  Unknown files, directories, metadata, markers or ambiguous acquisition are
  preserved. This removes only the guard directory containing its own marker,
  never a cover directory, image or stored event.
- Failed release does not undo a confirmed save or replace its error. Only the
  same runtime's known settled guard can retry release. A different marker from
  a newer runtime is not removed after a lost deletion acknowledgement.
- Concurrent access is rejected safely and can be retried after release. The
  recovery gate routes access barriers to its existing support/retry state, not
  to an empty/new draft or a destructive discard action. No new visible wording
  or layout was introduced.

The installed Expo native implementations were inspected. Android's exclusive
branch calls `mkdir`; iOS calls `FileManager.createDirectory` without intermediate
creation. The distinction between exclusive creation and idempotent parent
creation is also consistent with the [Foundation implementation](https://github.com/swiftlang/swift-corelibs-foundation/blob/main/Sources/Foundation/FileManager.swift).
This source inspection is not a physical filesystem acceptance test.

## Verification

Git base is `69f658380854e2dad909d1345e044c22c5ed9fb8`; the working tree remains
dirty and is not a frozen candidate. [Source hashes](verification/event-reference-source-2026-09-28.json)
identify the changed source, adapters and inspected native dependency files.

| Check | Result |
| --- | --- |
| New reference/storage coordination | 92/92 |
| Existing local event storage | 155/155 |
| Existing event publication | 28/28 |
| Existing encrypted event recovery | 80/80 |
| Existing event account deletion | 51/51 |
| Existing native cover preparation | 37/37 |
| Existing native cover cleanup | 43/43 |
| Existing native writer protection | 26/26 |
| Existing event/service image handoff | 66/66 |
| TypeScript and Expo lint | PASS; 0 errors, same 2 known warnings |
| Scoped tracked whitespace check | PASS |
| Locked-plan governance | PASS; 140 links, unchanged scope; 23/23 tests |
| Package-script integrity check | BLOCKED by existing EPERM at `tmp/font-diagnostics/bin` (C04) |

[Detailed results](verification/event-reference-coordination-2026-09-28.json)
include competing writers/readers, removal/addition, delayed discard, account
deletion, separate scopes, queued work, lost acknowledgements, abandoned callers,
ambiguous acquisition, unknown guard contents, and precise release failure.
The help-state routing assertion is a source check, not a newly rendered screen.
Earlier UI evidence is retained; no new visual or browser acceptance is claimed.

## Remaining limits

**A04 is still open.** This prevents a durable reference being lost through the
reproduced concurrent store operations. It does not yet coordinate final-file
claims between mounted drafts/readers, publication, recovery and last-reference
release. The existing final JPG retention remains enabled; no final image
deletion has been introduced. Store locks alone are not proof that a final image
has no users, and must not be treated as permission to enable garbage collection.

Only cooperating current implementations participate. Old runtimes or external
storage writers are not retroactively synchronized. Unknown native guards left
by process death remain blocked rather than being guessed stale from their age.
The support path remains available; automatic stale-lock removal is not claimed.
Actual native locking, process death and resource limits remain T08/T19/T20.

No full rescan, administrator/MFA change, deployment, commit, push or physical
mobile test was performed. The two existing lint warnings remain under B06.

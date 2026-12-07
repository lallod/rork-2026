# KurdLove: local chat storage and cache safety

Package 58, 22 September 2026. Focused local verification, not release approval.

## Implemented

- All local thread reads/writes use one serialized queue because the existing storage format keeps every conversation in one record. Concurrent appends no longer overwrite other messages, recipients or owners within one JavaScript runtime.
- A failed operation does not poison the queue. Incoming message/fallback values are validated and snapshotted before waiting.
- Malformed records and duplicate thread identities now stop reads/writes without resetting or filtering away stored data. No repair or deletion is attempted.
- Thread identity uses an encoded tuple instead of separator concatenation, avoiding ambiguous owner/recipient pairs without changing persisted records.
- Failed optimistic text/image/voice sends remove only their own original cache object. Newer messages and a replaced/confirmed object are preserved; the whole previous array is no longer restored.
- Story reply completion merges the stored snapshot with newer cached messages instead of replacing the complete list.
- Chat and story replies use UUID-based local IDs rather than millisecond timestamps.

## Fresh verification

| Check | Result |
| --- | --- |
| New local chat storage/cache behavior | 26 passed |
| Voice/text/story regression | 43 passed |
| Chat image/account regression | 61 passed |
| Local event visibility regression | 94 passed |
| Outbox recovery regression | 38 passed |
| Focused total | 262 passed |
| Active TypeScript and Expo lint | Passed |
| Implementation integrity | Passed |
| Active Sorani coverage/source review | Passed; 3,121 measured visible sources, zero missing |
| Package script integrity | Passed; 320 scripts across 10 packages |
| Master runner self-test | Passed; full scan not run |
| Web/iOS/Android JavaScript exports | Passed |

Tests exercise the actual storage module and screen callbacks, including the real QueryClient. Native storage and network are injected, not device-tested.

Local debug exports, without bytecode: `tmp/local-chat-storage-final`.

- Web entry: `ed284aed4acddf021763f0a98e353fd4`
- iOS entry: `16eb1af500aaa98a2b350a85a36baf9a`
- Android entry: `8eb8e3821cca1e38e614d3154758753c`

The Sentry organization/project warning remains. These exports are not signed native builds.

## Still open

- Durable composer drafts and shared-content context across navigation/restart are not implemented by this package.
- A same-ID storage retry is idempotent, but screen-level retry after an ambiguous local write acknowledgement still needs a durable operation identity. UUID uniqueness alone does not solve this.
- Read/refetch ordering and all cache reconciliation paths are not globally proven. The scoped optimistic rollback and story snapshot cases are covered.
- Serialization is per JavaScript runtime, not a cross-tab/process transaction. Physical process death and storage durability remain untested.
- Unreadable shared storage blocks local thread access until explicit recovery. No recovery interface, automatic reset or per-thread migration is added here.
- Existing QA-message filtering is unchanged. Transferred-image ownership and native recorder cleanup remain separate work.
- No browser/physical acceptance, backend change, full master scan, commit, push or publication in this package.

Continue with [the three-part plan](../PLAN.md#execution). All three parts remain open as complete deliverables.

# KurdLove: composer retention and local retry identity

Package 59, 22 September 2026. Focused local verification; Part 1 remains open.

## Implemented

- Locale changes translate an untouched route-provided prompt without resetting user-written text. Profile resolution no longer triggers the old destructive composer-reset effect.
- A locale refresh does not reactivate consumed shared-content context. Actual changes to incoming route context are handled separately from translation refreshes.
- Local text/image/voice sending retains the original message object and ID after a storage failure while the chat stays mounted. Retrying the same payload for the same owner/recipient reuses that identity.
- Successful acknowledgement releases that operation, allowing a later intentional identical message to get a new ID.
- Optimistic cache insertion checks message IDs, so a retry after a refetch does not add a duplicate row.
- Pending identities are bounded at 50 per mounted chat. Reaching capacity does not evict unresolved attempts or clear the composer; existing attempts can still retry.

## Fresh checks

| Check | Result |
| --- | --- |
| Composer/retry behavior | 23 passed |
| Local chat storage/cache | 26 passed |
| Voice/text/story behavior | 43 passed |
| Chat image/account behavior | 61 passed |
| Local event visibility | 94 passed |
| Outbox recovery | 38 passed |
| Focused total | 285 passed |
| Active TypeScript and Expo lint | Passed |
| Implementation integrity | Passed |
| Sorani active coverage/source review | Passed; 3,121 measured visible sources, zero missing |
| Package script integrity | Passed; 321 scripts across 10 packages |
| Master runner self-test | Passed; full scan not run |
| Web/iOS/Android JavaScript exports | Passed |

Behavior tests execute the actual callbacks and retry helper, including the real QueryClient. They are isolated checks, not mounted-device or browser acceptance.

Local debug exports without bytecode: `tmp/chat-composer-retry-final`.

- Web entry: `9aea9ac4c58423ab392bbf61286c7017`
- iOS entry: `1baba12959154b3bad62bb5cf9e3b3ea`
- Android entry: `d69623bb630e568bb5f2b9ab37f50e24`

Sentry organization/project configuration warning remains. These are not signed native installation builds.

## Remaining boundaries

- The retry map is in memory and scoped to the mounted chat. Unmount, restart, or a separately selected media URI does not retain the same attempt identity. Durable operation journaling remains open.
- Composer drafts and shared-content context are not yet persisted across navigation/restart. This package prevents refresh-driven erasure; it does not implement autosave.
- The unchanged source-prompt comparison cannot distinguish user-entered text exactly identical to that prompt from an untouched prompt. Explicit edit provenance is still a possible refinement.
- Story-reply ambiguous-write recovery, cross-runtime storage coordination, recovery UX for unreadable records, image ownership and native behavior remain open.
- No backend/provider changes, publication, commit, push, full master scan, physical acceptance or new visual acceptance in this package.

See [the three-part execution plan](../PLAN.md#execution).

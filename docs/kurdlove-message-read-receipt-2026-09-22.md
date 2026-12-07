# Package 78: confirmed, account-bound read receipts

Date: 2026-09-22. Part 1 remains open. No backend/migration changes, live messages, real account operations, commit/push or publication.

## Findings and changes

- `markLiveConversationMessagesRead` ignored the initiating user and used the shared Supabase session. It now uses the existing fixed-account message boundary with an explicit screen-lifetime guard. Membership must exactly match the requested conversation and account.
- The old query selected the latest incoming messages, potentially including messages not loaded by the screen. The caller now supplies its loaded unread IDs, with a 200-item limit and deduplication. The server query is restricted to those IDs and the active conversation. Returned rows must be incoming, undeleted, in scope and unique before any write.
- The old write returned no evidence, and the screen marked its entire requested set as read after any successful return. The helper now requests and validates the upsert response, including exact IDs, owner, timestamp and unique completeness. Only confirmed IDs are patched in the matching conversation. Empty, foreign, malformed and incomplete acknowledgements are errors, not success. Query/storage failure does not replay a send or invent a delivery outcome.
- The alternative API previously did no work but still caused the caller's success handler to set read flags. No corresponding API write contract was found. API and synthetic no-op paths now return an empty confirmed set, so no false success is applied. This does not add read-receipt support to those providers.
- Leaving the screen, losing focus, switching accounts or effect cleanup invalidates pending UI work. The existing account guard also now checks screen validity after the final asynchronous Supabase session check. A new test initially reproduced that final-check race and passed after the shared helper was corrected.

The existing database select policy permits users to read their own receipts; it was inspected but not modified. A request already dispatched can still finish on the server under its original account. The change prevents subsequent wrong-account work and stale UI effects; it does not claim network cancellation or transactional rollback.

## Verification

- 57 new actual-source cases pass. They exercise real account helpers, captured transport, membership/row checks, exact requested IDs, account/screen departure at each stage, unsupported providers, malformed acknowledgements, lost responses, and the actual chat effect's confirmation/cleanup behavior. Tests use isolated fixtures, not live Supabase.
- The 86 history-account cases and existing chat image-account, voice/text, project outbox, outbox recovery, outbox/draft recovery, account-isolation and chat-refresh checks pass.
- TypeScript passes. Targeted lint has no errors and the same two pre-existing duplicate-import warnings in `social.ts`.
- Implementation integrity, 76-function Supabase surface checks, frontend production configuration, 339 scripts across ten packages and master-runner regression checks pass. The receipt surface contract was updated to require the fixed-account boundary, requested-ID restriction and acknowledgement selection.
- No new browser screenshots or physical-device tests were run for this nonvisual change. The isolated effect tests are not React rendering, staging RLS acceptance or native acceptance. Previous package browser evidence remains historical.
- Clean diagnostic JavaScript exports pass for web, iOS and Android, with Supabase configured, authentication required and demo/E2E disabled. Output: `tmp/message-read-receipt-final`. Entries: web `entry-9879e2e4c213e47112438cf304b2502d.js`, iOS `entry-b7e3eb3bed519d1e501bd20cf39bc537.js`, Android `entry-aee076d57390b4bdf14f2af54d1d0332.js`. Each excludes the mock API URL and E2E access key and retains the v3 outbox. These are not signed native builds. Syntax and whitespace checks pass.

## Remaining work

1. Account-bound conversation lists and message requests still need review. History row validation, ambiguous conversation selection and pagination limits remain open.
2. Old projectless send queues still require exact delivery proof and explicit recovery. This package does not unblock them or resend their contents.
3. Project-bound drafts/copies/deletion markers, outbox retention, cross-runtime coordination and attachment ownership remain open.
4. Alternative API and synthetic read-receipt functionality require a supported server contract before implementation. Staging must verify receipt response representation and actual policy behavior. Failed receipt requests currently leave unread state unchanged and can retry through later normal refresh/focus lifecycles; there is no dedicated receipt-error UI.
5. App foreground/background visibility needs an explicit receipt lifecycle review: navigation focus alone does not prove that the native app is foregrounded. Physical iOS/Android behavior, native process interruptions, full release verification and the existing Sentry organization/project configuration warning remain unresolved.

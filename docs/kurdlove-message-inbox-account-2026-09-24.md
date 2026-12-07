# Package 79: account-bound inbox readers

Date: 2026-09-24. Part 1 remains open. No backend/migration changes, live messages, real account operations, commit/push or publication.

## Findings and changes

- Conversation, match and pending-request readers accepted an initiating user ID but selected the current shared session instead. They now use `withMessageAccount` with the expected owner and captured credentials. A missing or different authenticated account fails before reading the list.
- Conversation membership, latest/incoming messages, AI conversation RPCs, profile/settings/photo hydration and private read-receipt lookup use the initiating Supabase client. Account validity is checked after each asynchronous stage and again before returning the result.
- Private profile-photo signing also receives the initiating account. A retry cannot silently use a newly logged-in account, and account departure prevents subsequent signing attempts.
- The alternative API conversation and request readers use captured Authorization headers, verify the initiating identity and reject stale responses. The unsupported API match reader retains its empty/no-request behavior; this does not implement API matches.
- Existing privacy filters, approved primary photos, online-visibility preferences, hidden-profile omission, limits, sorting and synthetic conversation display behavior are retained. The shared profile helper's account parameter is optional only to preserve unmodified request-mutation callers; those write paths are not claimed fixed by this package.

Requests already dispatched may finish under their original credentials. This change rejects stale results and prevents following work from using another account; it does not cancel network requests or replace server-side access policies. Query caches already use owner-specific keys, but broader rendered account-switch and lifecycle acceptance remains separate.

## Verification

- 138 new actual-source isolated cases pass in `scripts/message-inbox-account-check.cjs`. The tests execute the three real readers, profile/receipt helpers, account-scope wrappers and media signer against controlled transports. They cover wrong/missing accounts, logout/switch at each stage, leave-and-return, missed auth events caught by the final check, captured credentials, private-image retries, server/transport errors, empty lists, retained query filters, unread counting and API behavior.
- Initial test setup omitted a timer in the isolated media-signing environment, causing three retry tests to fail. An injected deterministic timer corrected the fixture; all signing-error and account-departure retry cases now pass. No production behavior was relaxed to satisfy the tests.
- Existing read-receipt (57), history (86), image-account (61), voice/text (43), project-outbox (31), outbox-recovery, draft/outbox-recovery (36), account-isolation, chat-refresh and social-profile behavior checks pass.
- TypeScript passes. Targeted lint reports no errors and two existing duplicate-import warnings in `social.ts`.
- Implementation integrity, the 76-function Supabase surface check and frontend production configuration pass. The new test is registered in package scripts and the master runner. Script integrity passes for 340 scripts across ten packages; master-runner regression tests pass. These are not a fresh complete master scan.
- Syntax and whitespace checks pass. No new user-visible copy or visual layout was added.
- Clean local diagnostic JavaScript exports pass for web, iOS and Android with Supabase configured, authentication required and demo/E2E disabled. Output: `tmp/message-inbox-account-final`. Entries: web `entry-a59d79f28332f2bee6d7c124de16750d.js`, iOS `entry-086c49ae6850c90f6eca8967acb58a3a.js`, Android `entry-5688a7b7c890da3234eb7fcba5ed092a.js`. These are not signed native builds. Sentry still warns about missing organization/project configuration.
- No fresh browser screenshots, live Supabase/RLS acceptance, native installation or physical-device tests were run for this nonvisual change. Mocked query results do not verify real server policy behavior or prove completeness beyond the existing list limits.

## Remaining work

1. Review and fix initiating-account binding, ambiguous acknowledgements and late UI callbacks for creating, accepting and declining message requests, including conversation creation. Read-only list protection does not protect these mutations.
2. Review app foreground/background handling and screen lifecycle, including read receipts. Navigation focus alone does not prove the native app is foregrounded.
3. Recover older projectless send queues only with exact delivery/project evidence and explicit user action. No queued message was resent or discarded here. Project-bound drafts/copies/deletion markers, retention and cross-runtime coordination remain open.
4. Validate individual history/list rows, ambiguous memberships and pagination/count completeness. Existing limits of 80 conversations, 800 latest-message scan rows, 1,000 incoming-message scan rows, 50 requests and 12 matches are unchanged.
5. Complete attachment ownership, two-account staging flows, approved mobile/Sorani polish, admin work and final same-candidate verification. API/AI read-receipt support requires a supported server contract. Sentry organization/project configuration remains unresolved.

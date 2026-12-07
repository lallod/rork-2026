# Package 77: account-bound message history

Date: 2026-09-22. Part 1 remains open. No backend changes, real-account operations, commit/push or publication.

## Finding and scope

While reviewing recovery of old projectless queues, history readers were found to ignore the initiating account. Supabase reads followed the shared client's active session, including subsequent membership, media and receipt requests. The API reader similarly used the current global token. A result could complete under a different account from the query that requested it. This is a client account-isolation gap, not evidence of a live RLS bypass.

Chat history and conversation history used by reporting now run inside `withMessageAccount`. Supabase uses a captured-account client; API requests verify `/api/auth/me` and carry the captured authorization header. Membership, messages, AI-test history, media lookup, private URL signing and receipts stay with that account. Intermediate and final checks reject departed sessions. The shared media helper accepts this account without changing existing non-message callers.

No recovery action was added. Old queues remain preserved and blocked as documented in package 76. Ordinary history is NOT a delivery receipt: it is limited, may omit deleted messages, and its public model drops `client_message_id`. The API history contract does not establish a lookup by that ID. Empty history must never be interpreted as proof of non-delivery. Exact-identity proof and explicit recovery UX remain required.

## Verification

- 86 new actual-source tests pass with real account-scope helpers and media signing, using isolated transport fixtures. They cover chat, reporting, AI history, API fallback, wrong/missing owner, departure at each async stage, missed auth events, logout/relogin, media/receipt errors, empty results, membership enforcement and malformed API/AI history behavior.
- Existing image-account, voice/text, project-outbox, outbox recovery, outbox/draft, account-isolation and chat-refresh checks pass. These are selected regressions, not a full application master scan.
- TypeScript passes. Targeted ESLint has zero errors and two pre-existing duplicate-import warnings in `social.ts`.
- Implementation integrity, 76-function Supabase surface checks, frontend production environment checks, 338 package scripts across ten packages, and master-runner regressions pass. The surface checker now verifies the shared message-account provider boundary as well as its callers; its initial inline-provider expectation was outdated, including for the existing sender. No runtime guard was weakened.
- Nine selected browser cases pass: authenticated history rendering, old-queue preservation and failed-send draft preservation at 390x844 English, 360x800 English and 360x800 Sorani. A local mock API uses ordinary session restoration, authentication required and E2E disabled. No real message was sent. Other scenarios were skipped.
- Inspected `rork-2026-main/expo/.tmp/message-history-account/ckb-360x800/history.png`: history and composer fit. English message content is deliberate fixture data, not an app translation omission. This is not full visual/native acceptance.
- Browser fixture entry: `entry-9dc6eea5f2b9c3794fe28578bdd0728c.js`. It points to the mock API and must not be published.
- Clean diagnostic JavaScript exports pass for web, iOS and Android with Supabase configured, authentication required and demo/E2E disabled. Output: `tmp/message-history-account-final`. Entries are web `entry-a648e3595c58c26a6ff3970afa039f55.js`, iOS `entry-28af5e94a29c9ba7dbaa372ee881c126.js`, Android `entry-522fa8666bc0891660e5d190de086547.js`. Each excludes the mock API URL and E2E access key and retains the v3 outbox. These are not signed native builds or physical acceptance.
- English 390x844 screenshot was also inspected. Text/composer layout fits, but remote fixture avatars had not finished loading at capture; this is not image-loading acceptance. Syntax and whitespace checks pass.
- Package/runner checks initially hit sandbox permissions; approved local reruns passed. An incorrectly named environment-check command was corrected to `frontend-production-env-check.cjs`.

## Remaining work

1. Establish read-only exact delivery proof for old queues: backend, initiating account, original client message ID, conversation membership and matching content/attachment identity. Absent, conflicting, deleted and unknown results must remain preserved. Do not resend to discover delivery. Check Supabase, synthetic recipients and alternative API separately.
2. Add explicit recovery review and durable project-bound reconciliation without deleting unproven original data or consuming another project's draft. Project-bind drafts/copies/deletion markers and review outbox deletion/retention.
3. Review adjacent message operations, especially `markLiveConversationMessagesRead`, conversation lists and requests, which retain older account patterns. The two fixed readers do not make all messaging account-safe.
4. Strict row validation, ambiguous multi-member conversation selection, pagination limits, cross-runtime coordination, attachment ownership and downgrade behavior remain open.
5. Authenticated staging and physical iOS/Android verification remain required. The existing Sentry organization/project configuration warning remains unresolved.

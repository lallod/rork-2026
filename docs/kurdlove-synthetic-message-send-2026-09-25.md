# AI-Test Chat Send Receipts

Date: 25 September 2026. Local implementation and isolated verification only.

## Fixed Locally

- Added `202609250002_synthetic_message_send_receipts.sql`. It preserves the existing send function signature and stored rows, but validates all normalized message content before accepting an existing attempt. Different recipient, text, media, source activity or shared preview produces a conflict.
- The same authenticated sender and attempt ID reuse the saved message ID and timestamp. A unique-key conflict no longer performs a no-op update that could fire update triggers. The existing row is read and locked before receipt construction. Deleted messages are not resurrected or acknowledged as available.
- The send receipt includes `clientMessageId` and nullable `sourceActivityId`. The app requires both echoes and validates the source against the requested story/activity before retiring a draft or queue entry.
- New `send_beta_synthetic_profile_message_v2` requires an attempt ID. The app calls only this versioned RPC; a missing server function produces an English/Sorani update-required warning and retains the attempt and draft. It never falls back to a potentially successful legacy write with an incomplete receipt.
- Sender activity, profile visibility, source visibility/ownership, owned non-deleted media and the sender's block of the AI profile are checked before both first writes and retries. These remain disclosed one-way test chats, not simulated replies from real people.
- The old RPC shares the new conflict/receipt implementation once migrated. Legacy calls without an attempt ID remain distinct sends; no attempt is inferred from matching text.
- Automatic chat retry now surfaces update-required, conflicting-attempt and deleted-message failures instead of silently swallowing them. Newer unsent text remains unchanged.
- The existing Supabase smoke script now requires exact receipt identity, retries identical content, and separately expects a conflict for changed content. Its authenticated function allowlist includes the versioned RPC. These live checks were updated but not run against a remote project.

## Evidence

- `scripts/synthetic-message-send-check.cjs`: 68/68 new checks pass. It executes the actual migration, message table definitions and visibility helpers in local PGlite/PostgreSQL, with isolated auth/active-profile fixtures. Cases include all content fields, owner isolation, migration replay, pre-migration rows, blocked/private/deleted targets, media/source changes, storage rollback, missing RPC, strict client echoes and preservation of drafts/queues.
- `scripts/message-send-acknowledgement-check.cjs`: 157/157 checks pass, including updated AI receipt requirements and ordinary Supabase/API regressions.
- Selected scan: 17/17 stages pass, 186 not run. Evidence: `tmp/master-scan/2026-09-25T14-44-55-058Z-b9b997a6/results.json`. Includes source integrity, language coverage, runtime checks, AI history/client/SQL/send checks, outbox recovery, account/foreground guards, story replies and Expo type/lint checks. Catalog coverage reports zero missing active strings; that is not native-language proofreading.
- Final exported-app browser scenarios: English/WebKit 390x844 and Sorani/Chromium 360x844 both pass. Requests are intercepted and sent to the local SQL fixture; no external request is forwarded. Lost response plus reload retains one message and the same attempt ID, preserves newer text, and displays one UI row. A missing versioned server keeps the pending item and shows the translated warning before and after restart. Evidence and screenshots: `tmp/synthetic-message-send-mobile-2026-09-25/results.json`.
- Visually inspected English recovery and Sorani restart/update-required screenshots. No horizontal overflow or browser runtime errors were detected. Test message content is intentionally English user content in both locales.
- Normal web/iOS/Android exports pass in `tmp/synthetic-message-send-export`: web `52ff826a30525112523c6da427fe548e`, iOS `a29082c7db636ed666f3984696046457`, Android `51e79a4834eb20b9c6c6c32524d189b5`. These are JavaScript/Hermes exports, not signed native binaries. Sentry organization/project configuration remains a separate warning.
- Local preview on port 8098 was restarted and checked with the browser tool. Initial cold compilation exceeded the first navigation wait; the subsequent page load and sign-in navigation passed with no recorded browser errors. Screenshot: `tmp/synthetic-message-send-preview.png`.

## Activation And Remaining Gates

1. The migration has NOT been applied to Supabase. Apply it atomically in the agreed test environment, verify function permissions/schema cache and run the updated smoke checks before distributing this client. Until then, this local client intentionally cannot send AI-test messages to an older server; drafts are kept. Normal user-to-user message sending is unchanged by this continuation.
2. PGlite is a single connection. Queued repeated requests are not proof of real concurrent PostgreSQL sessions. Verify simultaneous matching/conflicting attempts, transaction rollback, actual JWT/RLS behavior and network interruption against staging.
3. Existing attempt uniqueness relies on the stored message row. Define retention/tombstones before hard deletion can allow an old attempt to create a new row. Source/media foreign-key deletion can clear references; those uncertain replays must remain blocked, not silently repaired.
4. Request-time access checks do not prove serialization with every concurrent block, moderation or deletion change. Raw media URI validation, shared-entity aliases and stored old confirmations remain separate contract work.
5. The prepared AI history migration is still unapplied. AI report submission and bounded full-history memory/network costs remain open. This send change does not implement AI replies, calls, push delivery or unrelated admin functionality.
6. Continue chat polish: confirmed-match-only introduction, its correct historical position, older-page error visibility and compact translated headers/notices. Complete physical iOS/Android keyboard, process-death, screen-reader and gesture tests separately.

The insert-conflict/read approach follows PostgreSQL's documented [Read Committed snapshot behavior](https://www.postgresql.org/docs/current/transaction-iso.html#XACT-READ-COMMITTED); independent-session acceptance remains necessary. The functions use an explicit trusted search path and restricted execute grants following [security-definer guidance](https://www.postgresql.org/docs/current/sql-createfunction.html#SQL-CREATEFUNCTION-SECURITY).

No commit, push, publication, remote migration or real-user data mutation was performed. This continuation does not close the entire release plan.

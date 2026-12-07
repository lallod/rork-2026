# Active Write Concurrency Report

Verified: 2026-08-02

## Scope

This report covers controlled concurrent writes against the active Supabase project using two full-lifecycle accounts plus 12 distinct, authenticated, launch-ready event-capacity accounts. The test uses real authentication, RLS, Edge Functions, RPCs, triggers, notifications, storage, durable client message IDs, and automatic cleanup. It does not claim long-duration capacity testing on physical devices.

## Guards Added

- Pair-scoped advisory lock around direct dating-conversation creation.
- Exact two-member check before reusing a direct conversation.
- Event-scoped advisory lock and atomic capacity check for `going` RSVPs.
- Pair-scoped advisory lock on reciprocal dating-action inserts so simultaneous likes cannot miss each other.
- Sender-scoped client message IDs with a partial unique database index.
- One atomically persisted message and optional attachment through `send_message_idempotent`.
- Durable AsyncStorage message outbox retried when the app resumes or the web client comes online.
- Ordered, serialized local outbox queue with legacy-state migration, fingerprint deduplication, and a 50-message bound per conversation.
- One attachment per message and mandatory media ownership by the message sender.
- Private message-media owners can read and safely retry objects in only their own storage folder before attachment.
- Immutable client message identity after persistence.
- Read-only catalog scan for duplicate direct conversations, duplicate active matches, and over-capacity events.
- Read-only scan for duplicate client message IDs, duplicate attachments, orphaned attachments, and cross-owner attachments.
- Independent cleanup scan for lifecycle auth users, profiles, and orphaned lifecycle storage objects.

## Live Concurrent Results

The disposable lifecycle completed successfully with:

- 8 comments inserted concurrently with no lost or duplicate rows.
- 12 upserts to one post reaction, resulting in exactly one row.
- 12 upserts to one story reaction, resulting in exactly one row.
- 2 simultaneous RSVP attempts for the final place, resulting in one success, one capacity rejection, and one attendee.
- 12 distinct authenticated attendees competing simultaneously for 5 places, resulting in exactly 5 accepted and 7 rejected without overbooking.
- All 7 rejected attendees retried while the event was full and all 7 remained rejected; after one accepted attendee cancelled, exactly 1 of 7 simultaneous retries received the freed place.
- All 14 lifecycle accounts passed current legal-consent and minimum profile-completion gates; their 21 temporary storage objects were removed after the run.
- 12 simultaneous conversation RPC calls from both directions, all returning one conversation ID and persisting one direct conversation.
- 16 messages inserted concurrently with no lost or duplicate rows.
- 12 simultaneous retries with one client message ID, all returning one message ID and persisting one row.
- Reuse of the same client message ID with changed content rejected.
- 8 simultaneous image-message retries, persisting exactly one message and one attachment.
- A cross-owner private-media attachment attempt rejected.
- 8 reconnect waves across two independent sessions per user, with 24 logical messages, 72 send attempts, and 6 token refreshes, persisted exactly 24 messages.
- Repeating one private-media upload from the secondary session retained exactly one storage object.
- Executable queue checks preserve order, deduplicate pending fingerprints, clear a middle item correctly, and reject item 51.
- 12 mixed all-surface waves completed 120 writes and 72 read-backs across community, story, Q&A, event, service, chat, and dating.
- The mixed soak refreshed secondary sessions 6 times and finished with exact expected row counts plus one reaction/RSVP/dating row per unique key.
- 12 likes and 12 reciprocal Super Likes started in the same concurrent batch, resulting in one action row per direction and one active match.
- Existing ownership, privacy, moderation, notification, deletion, and storage boundaries still passing in the same lifecycle.

## Cleanup And Catalog State

- local migrations: 98
- applied migrations: 98
- remaining migrations: 0
- duplicate direct-conversation pairs: 0
- duplicate active-match pairs: 0
- over-capacity events: 0
- duplicate sender/client-message groups: 0
- duplicate message-attachment groups: 0
- orphaned message attachments: 0
- cross-owner message attachments: 0
- disposable lifecycle auth users: 0
- disposable lifecycle profiles: 0
- orphaned lifecycle storage objects: 0

## Remaining Proof

- A multi-hour soak with more simultaneous accounts remains; the bounded 12-wave all-surface and multi-session reconnect soaks now pass.
- Launch-scale load and endurance testing with production-sized database resources remains; distinct-attendee capacity contention now passes with 12 accounts and 5 places.
- Native background/resume and interrupted upload behavior still needs a final pass on physical iOS and Android devices before store submission.

## Verification Commands

- `pnpm app:check`: passed.
- `pnpm rork:web:release-smoke`: passed with 77 interaction scenarios and no route failures.
- Full live lifecycle: passed with 14 authenticated accounts, 12-user event contention, retry, ownership, 120 mixed writes, 72 mixed reads, security, account deletion, and cleanup assertions.
- Migration plan: 98 local, 98 applied, 0 remaining.

One lifecycle attempt encountered a transient Supabase `504` while reading report evidence. Its cleanup scan was clean, and an unchanged immediate rerun passed the complete lifecycle.

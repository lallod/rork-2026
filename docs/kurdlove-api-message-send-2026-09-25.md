# Alternative API Message Delivery

Date: 25 September 2026. Implemented and checked locally, not deployed.

## Scope

This continuation closes a duplicate-delivery gap in the alternative Express/Prisma API. It does not change the normal Supabase or AI message-send contracts and is not full release approval.

## Changes

- New authenticated `POST /api/messages/send` requires a UUID v4 attempt ID. The client uses this endpoint without falling back to the legacy endpoint and requires the exact attempt ID in the acknowledgement.
- Message identity is derived from the authenticated sender and attempt ID. A retry returns the existing message and original timestamp. Reusing an attempt ID for different content returns a conflict rather than overwriting or duplicating content.
- Conversation creation and message insertion share a transaction. A concurrent unique-key conflict is resolved by reading and validating the winning message after rollback. Unrelated storage failures remain failures.
- Recipient availability, both directions of blocking, content access and read-receipt privacy are checked on retries too. A configured but unavailable database returns an error, never a demo-store success.
- Notifications are attempted only for newly created database messages. In the demo store, the new message and notification are written together using a temporary file and atomic replacement; failed writes leave the original memory and file intact.
- The legacy endpoint still accepts calls without an attempt ID as separate sends. When it receives an ID, it uses the same identity namespace as the new endpoint.
- New API outbox records carry a send-contract version. Older unconfirmed API records without that marker are preserved and held for review, not automatically replayed through the new endpoint. Confirmed older records can finalize without sending again. The warning is available in English and Sorani.
- History uses the existing bounded-query helper in strict mode. Explicit read updates are limited to the validated number of requested message IDs. Both send routes declare authentication middleware directly.

## Verification

- 92 new isolated API send checks pass: identical retries, concurrent attempts, all persisted content fields, owner isolation, spoofed senders, hidden receipts, block/privacy changes, transaction failures, notification failures and atomic demo-store failure recovery.
- Eight new upgrade checks pass within the 39-case outbox project suite. They cover preservation and refusal to replay older unconfirmed records, confirmed-record cleanup and unsupported versions. Together with the send suite this adds 100 checks.
- 20 isolated local HTTP groups pass: ten existing read/history groups, nine new send groups and a send replay in a fresh API process. The HTTP server uses a temporary demo store and test identities, not real accounts.
- The selected scan passes 19/19 stages; 183 other stages were not run in this selection. Evidence: `tmp/master-scan/2026-09-25T11-56-57-083Z-593279e7/results.json`. After the final backend bounded-query and explicit-authentication adjustments, API build, 99 history checks, 49 read checks, 92 send checks, 20 HTTP groups, authentication integrity for 94 routes and performance integrity were rerun successfully.
- Final mobile-browser scenarios pass for English/WebKit at 390x844 and Sorani/Chromium at 360x844. A simulated lost response followed by reload creates one message and one notification, preserves newer unsent text, and does not replay a pre-upgrade uncertain attempt. Evidence and screenshots: `tmp/api-message-send-final-mobile-2026-09-25/results.json`. External requests were intercepted; no real messages were sent.
- The API fixture web export used by those scenarios is `tmp/api-message-send-final-web`, entry `2afc7479a3782039c92bde47b84fa0c5`.
- Normal web, iOS and Android JavaScript/Hermes exports pass in `tmp/api-message-send-final-normal-export`: web `e175b3c902c893b0dc4fc4488552ea90`, iOS `f626bf6ca3b72302666c945db6b784bf`, Android `09a9dfe43767bdb2cb8697c2a448e83d`. These are not signed native builds or physical-device approval. The missing Sentry organization/project warning remains.
- The local preview was restarted with the final source. Welcome and sign-in navigation were checked without browser errors. The first page request timed out while Metro compiled; the subsequent loaded page and navigation passed. Screenshot: `tmp/api-message-send-preview.png`.

## Remaining Gates

1. Deploy the alternative API to an agreed test environment before distributing an API-configured client. Verify real Prisma/PostgreSQL transactions, concurrent workers and lost-response retries there; the source concurrency fixture models transactions and is not a real PostgreSQL test.
2. Complete the AI attempt-ID/source-activity acknowledgement and content-conflict contract. This continuation does not provide that server guarantee.
3. Review/export and [explicit local stopping](kurdlove-uncertain-message-stop-2026-09-26.md) were added on 26 September. Stopped attempts retain original data and unknown delivery; equivalent content cannot receive a replacement ID. Verified delivery reconciliation and projectless/corrupt queue recovery remain open. Local stopping is not proof of receipt or non-receipt.
4. Define deduplication retention before hard-deleting message rows. Current retry identity relies on the stored message; a tombstone or expiry contract is needed if retention removes it.
5. Database notification delivery is best effort after message commit. A crash between the two may omit a notification; there is no durable transactional notification outbox yet.
6. Atomic demo writes cover this new send operation in one API process. Other demo writers, multi-process coordination and damaged-store recovery are not upgraded here.
7. Finish raw attachment/canonical-ID contracts, validation of already stored confirmations, and acceptance tests for concurrent access-policy changes. Request-time validation is not proof against every policy-change race.
8. Apply and verify the prepared AI history reader only in the agreed environment. Its migration remains unapplied. Full-history memory/network budgets, native scroll/keyboard/process-death tests and the misleading match banner remain open.
9. Complete the broader app/admin, integrations, accessibility and physical-device release checklist. Selected passing tests are not a fresh whole-repository security approval.

No commit, push, publication, remote migration or real-user mutation was performed in this continuation.

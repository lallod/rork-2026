# KurdLove: message-send acknowledgement validation

Date: 25 September 2026. Package 85. Frontend and local test tooling only.

## Scope and outcome

Message-send responses are now checked before they can become a confirmed outbox
receipt or retire a draft. A missing, malformed or contradictory response remains
an unconfirmed attempt with its original identity. This applies to ordinary
Supabase chat, disclosed AI chat and the alternative API, including story replies
which use the same transport.

This is stronger client validation of the current contracts, not a new server
idempotency guarantee. No backend, migration, provider setting or real account was
changed. Nothing was committed, pushed or published.

## Implemented

- Snapshot the submitted payload and allocate its client ID before account capture.
  Later mutation of the caller's object cannot change the expected acknowledgement.
- Validate raw responses before permissive message mapping. Require a message ID,
  valid timestamp and the transport's read-state shape; reject deleted messages.
- Check sender, intended recipient or exact conversation membership, message type,
  body, media and visible shared-content fields against the submitted snapshot.
- Ordinary Supabase replies must contain exactly one message with the exact client
  ID. A captured-account membership read must confirm exactly the sender and
  intended recipient in the returned conversation before accepting it.
- AI replies must identify the exact AI conversation and identities, use the
  existing SQL body normalization and match media/shared-content metadata. Any
  supplied client-ID echo must agree; absence is handled as a documented contract
  limitation, not proof of idempotency.
- Alternative API replies need a complete message whose ID matches the response
  envelope. An ID-only response no longer fabricates a successful local message.
  The current server's body defaults are validated for media and shared content.
- Recheck the initiating account after replies and membership reads. Existing
  foreground/lifecycle guards continue to protect dispatch and UI completion.
- Keep the draft, queued attempt and original client ID when validation fails.
  Explicit retry can finalize a later valid reply without clearing newer typing.
- Add four missing Sorani catalog entries for shared profile/post/event/service
  descriptions. Keep the fixed AI protocol metadata out of translation lookup.

The new pure validator is in
`rork-2026-main/expo/lib/messages/messageAcknowledgement.ts`; transport integration
is in `rork-2026-main/expo/lib/api/social.ts`.

## Verification

### Focused source checks

993 focused checks pass, including 157 new acknowledgement cases:

| Check | Passed |
| --- | ---: |
| Message-send acknowledgement | 157 |
| Chat image/account safety | 61 |
| Message-send foreground | 46 |
| Native media lifecycle | 75 |
| Story reply recovery | 36 |
| Chat outbox/draft recovery | 36 |
| Chat share-context recovery | 36 |
| Chat voice/text safety | 43 |
| Message history/account | 86 |
| Message-request actions | 169 |
| Synthetic comment safety | 116 |
| Post-comment reads | 118 |
| Community client comments | 14 |

The new tests execute actual transport, validator, account guards, message mappers
and selected chat/outbox/draft/story callbacks with isolated fixtures. They cover
wrong identities/content/media, partial data, mismatched IDs, membership failures,
late account changes, interrupted recovery and deliberate same-ID retries. They
do not contact a real database or prove server transaction behavior.

TypeScript and targeted ESLint pass with zero lint warnings. Implementation
integrity, 78 live-surface checks, production frontend environment checks,
package-script integrity (346 scripts in 10 packages) and runner self-tests pass.
The new check is registered as `active-app:message-send-acknowledgement-check` and
as a local quality stage in the master-scan runner. This is not a fresh full
master scan.

Final language inventory: 734 files, 3,191 registered user-visible sources,
3,297 unique active sources, 408 dynamic patterns and 2,614 manual Sorani sources.
Catalog coverage reports zero missing entries. Dynamic coverage (237 checks),
active-source review and font contract (12 checks) pass. Automated coverage does
not replace human Sorani proofreading.

### Final-source browser matrix

18/18 final-source browser runs pass: six selected scenarios at EN 390x844,
EN 360x800 and CKB 360x800:

- Reject an incomplete send acknowledgement, retain draft/queue, then retry.
- Reject a contradictory send acknowledgement, retain draft/queue, then retry.
- Recover a known acknowledgement after foreground interruption.
- Image-picker dialog lifecycle.
- Image acknowledgement lifecycle.
- Story reply recovery after restart.

These are local mock-API Playwright checks, not real mobile or staging tests.
Screenshots are under
`rork-2026-main/expo/.tmp/message-send-acknowledgement/`, with one folder per
language/viewport and `incomplete.png` / `mismatched.png` in each. The narrow Sorani
image was visually inspected: RTL layout and retained composer fit without
horizontal overflow. The existing error notice's green styling remains a visual
follow-up in Part 2; it was not redesigned here.

### Platform exports

Final diagnostic exports, including the four Sorani entries, are in
`tmp/message-send-acknowledgement-final`:

| Platform | Entry bundle |
| --- | --- |
| Web | `entry-b9a1bbc2531d961533cd819d89054f43.js` |
| iOS | `entry-311748d2dc080bf108924de97238e03b.js` |
| Android | `entry-440cc8c7f4932b87b302b1c494729db1.js` |

All three contain the new validator and translation entries, and none contains
the local fixture API address or fixture access-state marker. These are unsigned
JavaScript diagnostics, not installable signed builds or native acceptance.
The existing Sentry organization/project configuration warning remains open.
The separate Expo `dist` directory is a mock-API browser artifact and must not be
published.

### Verification corrections

Initial browser invocations needed approved Chromium process access and the
harness's exact scenario separator. A test expected a send button after the
composer correctly became empty; that expectation was removed, not the draft or
outbox assertions. Sorani tests now use Sorani user-entered fixture text so the
language scanner does not mistake test content for untranslated UI.

The Windows patch tool reported failures after partially applying catalog edits.
Final TypeScript detected repeated translation keys; they were removed, leaving
exactly one entry per key. Final TypeScript, lint, language checks and exports were
rerun. Earlier failed invocations are not counted as passing evidence.

## Remaining contract and acceptance limits

- Ordinary Supabase currently has a client-ID uniqueness contract and content
  checks, but actual concurrency, RLS and lost-response retry still need staging
  verification. A membership-read failure can occur after a successful write;
  the client deliberately leaves that attempt unconfirmed with the original ID.
- The AI SQL reply does not echo `client_message_id` or `source_activity_id`, and
  its conflict path does not verify every newly submitted field. Matching visible
  response data cannot prove which attempt produced it. This needs server work.
- The alternative API currently ignores `clientMessageId` during message creation.
  It can duplicate a message after an unknown result and retry. Client validation
  cannot repair that. Add server idempotency and a complete receipt contract before
  claiming exactly-once behavior.
- Canonical recipient-ID aliases need an explicit API contract. A different ID is
  rejected rather than silently assumed equivalent.
- Raw attachment storage paths and AI source-activity identity are not fully
  echoed, so this package cannot independently confirm those associations.
- Previously stored confirmed receipts are not retroactively revalidated.
- Physical keyboard/safe-area behavior, OS dialogs, process death, live delivery,
  cross-runtime coordination, project-bound drafts, older queues, media ownership
  and broader app/admin acceptance remain open. Part 1 is not complete.

## Next local package

Harden local/demo message-request storage. `lib/messages/localRequests.ts` still
turns malformed JSON into an empty request list, filters invalid rows and rewrites
the shared list without a common queue. Preserve damaged data, serialize updates
within one runtime and handle partially completed request/conversation acceptance
explicitly. Keep cross-runtime and server acceptance as separate open boundaries.

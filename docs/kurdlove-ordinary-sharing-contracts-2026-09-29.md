# A06: ordinary-chat shared-content boundary

Date: 2026-09-29. Delivery evidence for `PLAN.md`, not another task queue.

## State

Client correction and the exact SQL candidate are now delivered and verified
in staging: **134/134 real Auth/HTTP/Storage afterchecks pass**, following
106/106 local checks, 96/96 rollback-only staging checks and 17/17 probe safety
checks. Activation and HTTP harness safety checks pass 6/6 and 8/8 respectively.
The owner replied "Neste" to the exact single-file activation question.
`202609290003_message_shared_content_reference_guard.sql` was activated with
independent readback; staging now records 176 migrations. No production,
admin/MFA, flag, app publication, commit or push change was made.

This package has no remaining H03 approval, activation or HTTP-aftertest step.
The next A06 work is only the remaining reference/reaction/identity/RSVP and
server-access boundaries named in the locked plan.
Previously delivered AI sharing/media, attachments, profile photos and chat are
not reopened. The common client send preflight was touched, so only its related
local regressions were repeated.

## Reproduced Findings

- Before editing, the actual ordinary history function returned the stored
  title and `https://untrusted.invalid/track` image without calling the current
  content reader. An empty current preview response made no difference because
  it was never requested.
- The actual sender silently converted an `ai:<UUID>` event share into a plain
  message. Its send call contained a null shared ID and returned success.
- The old SQL trigger plus current moderation-visibility helper accepted private
  posts/events with arbitrary shared image URLs. These are two instances of the
  same missing public-content boundary, not two independent security systems.
- The same guard accepted a service-item ID, although shared-card navigation and
  the public content reader require a provider ID.
- An image-only privileged update did not run the old share trigger. Ordinary
  member updates affect no rows under staging RLS; this is a trigger coverage gap, not
  evidence that an ordinary member could remotely update someone else's message.

SQL findings were initially reproduced using actual definitions in local PGlite.
The private post/event and image-only update cases were subsequently reproduced
with disposable fixtures in staging. No existing user's data was exploited.

## Changes

- Ordinary sending and AI sending now share the existing captured-account
  preview preflight. Only one supplied share is accepted. Empty, malformed or
  misleading aliases fail before dispatch instead of dropping the attachment.
- Ordinary history, conversation/report lookup and successful sends render
  current original-content previews through the existing authenticated reader.
  They no longer render saved share titles/images. Missing or inaccessible
  originals leave message text without a stale clickable card.
- AI activity routes regain `ai:`; profile routes remain UUIDs. Database IDs are
  normalized UUIDs. Message-supplied preview URLs are not sent or accepted as
  acknowledgement fields. Snapshotted titles remain part of exact send receipts,
  but are not used to render cards.
- The existing reader supplies viewer-specific visibility, block, profile-photo
  privacy and asset checks. Reader errors do not trigger a stored-data fallback.
  Captured account/screen checks apply across lookup/signing and before dispatch.
- The SQL candidate uses that same private original-content resolver for new
  ordinary shares. It rejects partial/wrong targets, raw preview URLs, orphan
  titles, titles above 300 characters and unused nonempty JSON share metadata.
- All saved share fields become immutable, including direct privileged updates.
  Soft deletion and unchanged metadata remain possible if the original is now
  hidden. Existing rows are not rewritten. Conversation membership, attachment
  guards, send RPC signatures and exact-retry comparison remain unchanged.
- No new UI text was introduced. Existing English/Sorani errors are reused.

## Verification

[Detailed local results](verification/a06-ordinary-sharing-2026-09-29/local-results.json)
contain **106/106 passing** checks, including four explicit old-behavior
reproductions. Tests exercise actual SQL and extracted client functions with a
fixture schema and fixture auth/profile/completion/conversation-creation
dependencies. They do not claim the full staging schema or real HTTP behavior.

Coverage: all four real and four synthetic share types; exact send receipts and
conflicting retries; private/hidden/deleted originals; actor/recipient blocks;
expired service listings; forged/orphan/partial payloads; immutable share fields;
direct insert checks; ownership/membership boundaries; owned media attachment;
history and exact report lookup; captured tokens; deduplicated lookup; invalid
responses; account/screen/foreground departure; and text-only compatibility.

| Impacted local check | Result |
| --- | --- |
| Ordinary sharing candidate/client | 106/106 |
| AI sharing SQL/client regression | 112/112 |
| Message send acknowledgement | 157/157 |
| History account isolation | 89/89 |
| History validation | 140/140 |
| Chat image account safety | 61/61 |
| Send foreground boundary | 46/46 |
| AI message media | 50/50 |
| Expo TypeScript | exit 0 |
| Changed product file ESLint | exit 0 |

These overlapping counts are not a readiness percentage.
Plan governance also passes: 191 evidence links, unchanged locked scope and
23/23 governance tests. This is plan consistency, not mobile-readiness proof.

### Test Setup Corrections

The first local SQL setup used `author_id` instead of `reviewer_id` on its
synthetic-review dependency fixture. It failed before product assertions. The
fixture column was corrected; no product SQL was changed for that error.

The older acknowledgement suite initially passed 149/157: its eight ordinary/AI
share cases supplied no canonical reader response. Each now supplies a valid
target while retaining the mismatched-snapshot acknowledgement rejection. The
suite then passed 157/157. These were stale test fixtures, not eight app defects.

## Rollback-Only Staging Proof

[Staging results](verification/a06-ordinary-sharing-2026-09-29/staging/results.json):
**96/96 PASS**, run `60ecf191-ac2f-4d92-8ef7-2aef5e0d3b6d`,
2026-09-29 08:08:11-08:08:43 UTC, project `jajzwkfwuoxkvisvznet`.
Only three newly generated ordinary accounts and their transaction-local content
were written. Existing AI profiles/activities were read, never changed. Service
eligibility used transaction-local simulated payment metadata, not a provider.

- All four real and four AI share types sent successfully with exact retries and
  current canonical previews. Conflicting receipts and malformed payloads failed.
- Private/hidden/deleted content, expired listings, author blocks and recipient
  blocks enforced visibility. Soft deletion still worked after originals changed.
- Direct inserts, sender impersonation, outsider membership, anonymous access,
  five immutable share fields and owned attachments were checked.
- Existing plain and legacy-preview rows remained byte-for-byte unchanged.
  Legacy URL retries were rejected explicitly, confirming the rollout caveat.
- Only the intended trigger and function changed inside the transaction. Other
  captured policies, privileges, functions, flags and migration ledger matched.
- Unconditional rollback and an independent connection confirmed identical
  before/after schema fingerprints and data fingerprints across 29 tables,
  including users, MFA, messages, notifications and push queue. Zero fixture
  accounts, messages or assets remained. No permanent SQL activation occurred.

Prepared [exact candidate package](verification/a06-ordinary-sharing-2026-09-29/staging/candidate-package.json)
and [rollback reference](verification/a06-ordinary-sharing-2026-09-29/staging/rollback-reference.sql)
were preparation artifacts, not by themselves activation/rollback approval.
The subsequent approval and activation are recorded below. Baseline fingerprint:
`95916efef075b5209e054db0a72e7835832c6b84de0ddbb4f9bcfd962bb06416`.
Transaction-local candidate fingerprint:
`8f6204c79bfd236e4d99ec0c263845b776040e7ee19563ba400e2e2a16abb82b`.

[Probe safety results](verification/a06-ordinary-sharing-2026-09-29/staging/safety-results.tap)
pass 17/17: target/confirmation/host/CA, rollback-only arguments, exact SQL,
verified TLS, prior schema, guard source, trigger effects and scope comparison.
The default test runner hit local `spawn EPERM`; running the same test module
directly completed all 17 tests without subprocess spawning.

Two earlier staging runs are retained as evidence of test corrections, not
product failures:
[membership expectation](verification/a06-ordinary-sharing-2026-09-29/staging/membership-expectation-run.json)
expected `42501`, but an earlier trigger correctly rejected with `P0001` and
`Message sender must be a conversation member.`;
[update expectation](verification/a06-ordinary-sharing-2026-09-29/staging/update-expectation-run.json)
expected a permission exception, but staging grants UPDATE while RLS permits
zero rows. The corrected test checks zero returned rows and an unchanged saved
title. Both runs rolled back and passed independent cleanup checks. The local
fixture now models that same grant/RLS distinction; its 106 tests still pass.
Neither correction changed product SQL or weakened access controls.

## Activation And HTTP Aftertest

[Activation receipt](verification/a06-ordinary-sharing-2026-09-29/activation/receipt.json)
records the exact approved file and SHA, atomic function/trigger plus ledger
update, and independent readback at 2026-09-29 10:09:52 UTC. Only one function
and one trigger changed; existing data and MFA were unchanged. The applied
schema fingerprint is
`99cfe945eda2906fdbd35647dc236e974b3fcd7bd99eca8c368fc4c8fd47907f`.
The [approved package](verification/a06-ordinary-sharing-2026-09-29/activation/approved-package.json)
preserves the user's approval context. [Activation safety tests](verification/a06-ordinary-sharing-2026-09-29/activation/safety-results.tap)
pass 6/6, including rollback on precommit failure and no automatic retry after
uncertain commit acknowledgement.

[HTTP results](verification/a06-ordinary-sharing-2026-09-29/http/results.json)
pass **134/134**, run `72236f79-e1ae-4c17-944b-a1c7be28e365`,
2026-09-29 10:10:58-10:11:26 UTC. Three real disposable ordinary Auth users
signed in with authenticated JWTs. All HTTP app actions used their tokens,
never the service-role token. Elevated access was limited to fixture setup,
fixture state changes and provenance-checked cleanup; existing AI targets were
only read.

- The actual app's extracted ordinary sender, preview reader, media resolver and
  message mapper sent and reopened all four real and four AI share types.
  Both conversation members received canonical cards and unchanged saved rows.
- Exact retries succeeded; conflicting attempts, malformed references, raw
  preview URLs, orphan titles and metadata were rejected. Direct inserts could
  not bypass the guard. Valid direct member insertion remained possible.
- Anonymous and unrelated users could not read messages; outsiders and forged
  senders could not insert. Member updates affected zero rows under RLS.
- Both readers retained message text without stale cards for private, hidden,
  deleted, expired or private-profile originals. Old/new sends were rejected
  while unavailable and exact saved receipts returned after restoration.
- Recipient-specific author blocking hid only that reader's card; conversation
  blocking prevented sending and reading. Private photo modes prevented both
  image previews and direct signing.
- Real uploaded PNG bytes were returned through app-resolved event/profile
  previews and a recipient's shared private attachment. Public cover assets
  could not be reused as private attachments. Plain text still worked.
- All three fixture users, sessions, messages, conversations, media metadata,
  consents and uploaded files were removed. Independent checks confirmed zero
  residue and unchanged captured data across 29 tables, including notifications
  and push queue. Schema, grants, flags and ledger matched the pretest state.

The first [HTTP run](verification/a06-ordinary-sharing-2026-09-29/http/anonymous-expectation-run.json)
stopped after an anonymous read correctly returned HTTP 401 / `42501`; the
probe had expected an empty list. The expectation now accepts that explicit
permission denial or a successful empty result, never returned message data.
That run also cleaned all three accounts/files and passed independent readback.
No product code or database permissions were changed for this harness correction.

[HTTP safety tests](verification/a06-ordinary-sharing-2026-09-29/http/safety-results.tap)
pass 8/8. [Current source identity](verification/a06-ordinary-sharing-2026-09-29/http/source-manifest.json)
records 38 files. The 34 previously verified sources are unchanged. Earlier
local regressions remain valid; there was no new product edit requiring another
full regression or UI scan. This is not native rendering, live admin action,
concurrency or whole-app launch acceptance. The account wrapper and history-row
retrieval are supplied by the HTTP harness, not a rendered app screen.

## Source Identity And Limits

[Source manifest](verification/a06-ordinary-sharing-2026-09-29/source-manifest.json)
records the local product, migration and test dependencies. Candidate SHA-256:
`1bc910b5dff79768234ad9a050519e3d8e6c09ed0e6d0e4de07c7bf6d6d77ebe`.
This is not a frozen release build and does not override older delivery manifests.
The later [staging source manifest](verification/a06-ordinary-sharing-2026-09-29/staging/source-manifest.json)
records the corrected fixture and new probe dependencies; the original manifest
is preserved as the earlier local delivery identity.

- Rollback-only proof, approved staging activation and genuine Auth/HTTP/Storage
  aftertesting are complete for this exact package. Production is unchanged.
- New app code needs the already delivered shared-content reader. Older clients
  that send preview URLs will be rejected by the candidate. App/SQL rollout and
  retained older pending attempts must be handled together; do not replace attempt
  IDs or clear drafts to bypass an unconfirmed send.
- Stored historical snapshots remain in the database. The new app stops rendering
  them; this is not server-side redaction of old rows or security approval for old
  app versions. Signed URLs already issued retain their normal lifetime.
- Content changes are reflected on the next preview fetch, not instant remote
  revocation of an already displayed image. Physical/native rendering, networking
  and process boundaries remain their existing T checks.
- No concurrency, native-device, admin-action, worker-schedule or complete app
  acceptance is claimed. The remaining A06 items stay in the existing plan.

# A06: synthetic-chat shared-content boundary

Date: 2026-09-29. Evidence for `PLAN.md`, not another task queue.

## State and scope

`202609290002_synthetic_message_shared_entities.sql` is now activated in staging
and independently read back: **175/175 migrations**. The owner answered `Neste`
after the exact single-file staging activation/aftertest question. No production
activation or app release, commit or push was performed. Existing admin/MFA,
flags, workers and schedules were untouched.

The preceding 112/112 local checks and 97/97 rollback-only staging checks remain
valid. Actual Auth/HTTP/Storage aftertest now passes **116/116** using the app's
extracted sender and preview/media reader code. Two disposable ordinary accounts,
their content and three physical PNG files were removed and independently checked.
The earlier unsuccessful test-expectation run also has complete cleanup evidence.

This addresses the already reproduced A06 failure: AI messages accepted a
nonexistent shared event ID and arbitrary preview URL. It also addresses the
corresponding client history behavior that trusted stored titles/preview URLs.
The completed chat, attachment and AI-media packages remain delivered.

## Implementation

- A private SQL resolver checks the current original post, event, service
  provider or profile. Real content requires its corresponding active/approved,
  undeleted and public state; synthetic content uses the existing visibility
  functions. Real/synthetic actor blocks are checked. Service references are
  provider IDs, not listing IDs. Synthetic activity links regain their `ai:`
  route prefix; profile links remain UUIDs.
- A new authenticated, active-user read RPC resolves up to 200 validated
  references. The internal helper is not callable by ordinary users. Missing or
  inaccessible content is omitted; no arbitrary entity type or URL is accepted.
- The existing synthetic send function rejects unresolved/partial references,
  orphan titles and all nonempty message-supplied preview URLs. Length limits
  apply to title/meta. The versioned wrapper and receipt fields are unchanged.
  Current private message-media guards, exact retries and conflicting-attempt
  behavior are preserved; no stored messages are rewritten.
- The client resolves share cards through the captured account before sending
  and when reading history. It sends no preview URL. Titles and images come from
  the current original content, not from the message snapshot. If the original
  is no longer available, the message text remains without a stale clickable
  card. Malformed responses and lookup failures fail closed instead of using
  a legacy URL fallback.
- Media assets take precedence over legacy image URLs. Hidden/unreadable assets
  have no external fallback. Profile images require approved, undeleted assets
  belonging to that profile, in the profile bucket, with its visibility setting
  absent/default-visible or explicitly visible. Match-only/approval-only photos
  are omitted from these public share previews, including for their owner.
- Client image links allow HTTPS without embedded credentials. Profile storage
  paths must belong to the returned profile and exclude traversal/encoded path
  tricks. Account/screen departure stops late history or send dispatch.
- The two new server error strings are included in the Sorani manual catalog.
  This is not human Sorani acceptance (H05).

## Local verification

[Detailed results](verification/a06-synthetic-sharing-2026-09-29/local-results.json)
record **112/112 passing** checks against the actual candidate SQL in PGlite and
the actual extracted client functions. Auth/profile dependencies and transport
are fixtures, not real Supabase requests or native UI.

Coverage includes baseline reproduction, four real and four synthetic content
types, canonical previews, type/ID/alias validation, exact retries, visibility
changes, blocks, expired service listings, profile privacy/asset ownership,
private attachment regressions in the replacement function, reader grants,
bounded inputs, bad response shapes, unavailable RPC, URL/path rejection,
captured-token signing, de-duplication and departure before dispatch.

Impacted existing local regressions also pass:

| Check | Result |
| --- | --- |
| Synthetic message media | 50/50 |
| Message history account isolation | 89/89 |
| Synthetic message history | 43/43 |
| Synthetic send receipt suite | 68/68 |
| Chat image account safety | 61/61 |
| Expo TypeScript | exit 0 |
| Changed-file ESLint: social.ts and soraniManual.ts | exit 0 |

The existing send suite exercises its historical SQL fixture; the new suite
separately applies this exact candidate and verifies preserved text/media and
sharing receipt behavior. These overlapping counts are not readiness percentages.

### Corrections during verification

- The first 79-case run passed 75. One candidate variable shadowed a media owner
  column; it was qualified/renamed. Three test expectations were wrong because
  existing history validation already rejects unknown types; those expectations
  were corrected without weakening product validation. The 79 cases then passed.
- TypeScript found two nullable-client type errors at narrowed call sites; fixed,
  then the type check and changed-file lint passed.
- Subsequent schema review found that the initial local fixture invented an
  `is_private` photo column. Actual schema uses `profile_photo_privacy_settings`.
  Both candidate and fixture were corrected, using the linked approved asset
  and its owner. Private-event visibility was also added before delivery.
  Intermediate local passing results are not staging-schema proof.
- Additional checks bring the saved final result to 112/112. An attempted nested
  local process wrapper could not capture output; the direct test command was
  used instead and succeeded. This was tooling, not an app failure.

## Rollback-only staging verification

[Staging results](verification/a06-synthetic-sharing-2026-09-29/staging/results.json)
record **97/97 passing** checks on `jajzwkfwuoxkvisvznet`, run
`d356ba45-8577-4e88-8355-a44d95ceb9fa`. The actual candidate SQL was applied only
inside the test transaction. The final probe enforces the exact project, host,
TLS certificate, source hash and baseline, and accepts only rollback mode.
[Probe safety results](verification/a06-synthetic-sharing-2026-09-29/staging/probe-safety-results.json)
record **13/13 passing** local safeguards, not additional product acceptance.

Coverage includes baseline reproduction, real and synthetic post/event/service/
profile shares, canonical routes and previews, both sender endpoints, exact
retry behavior, inaccessible originals, profile photo privacy, hidden media,
blocks, private attachments, direct-table bypass, helper/anonymous permissions,
input bounds and account-separated history. Existing AI targets were read only.
Only new disposable ordinary identities/content were mutated. A zero-value,
transaction-local simulated payment row satisfied the existing service-listing
guard; no payment provider was called or purchase feature enabled.

The transaction was unconditionally rolled back. A separate read-only connection
confirmed identical before/after schema and data fingerprints, unchanged MFA,
174 migration records and zero remaining test identities, profiles, media
metadata, messages, events, posts, providers or simulated payment rows.

| Identity | SHA-256 |
| --- | --- |
| Candidate SQL | `69c961f262ecd60a2aba7730c09a9deb26bf098f8af106f3464c11aa821cb0b8` |
| Successful probe | `1149fbecf970d95f9a59c4f2ff0fa1ca4c13b8e49bbdc3984fe2fee1218bc086` |
| Before and independent after snapshot | `63653433c5ceb9bfba316ea01d4a5aaa69b6c392e9a43c11b76312a8f21f1de5` |
| Transaction-local candidate snapshot | `3d3e133c732c93667eace8f564e98340dd6fe7179883b17ba082d79a46f4f953` |

[Candidate package](verification/a06-synthetic-sharing-2026-09-29/staging/candidate-package.json)
preserves its historical `PREPARED_NOT_ACTIVATED` state. Its
[rollback reference](verification/a06-synthetic-sharing-2026-09-29/staging/rollback-reference.sql)
was generated but not executed; future use requires its own target/state checks.

### Staging fixture corrections

- The [first run](verification/a06-synthetic-sharing-2026-09-29/staging/fixture-payment-run.json)
  stopped during fixture setup because an active service listing needs a payment
  record. The probe added only simulated metadata inside the transaction.
- The [second run](verification/a06-synthetic-sharing-2026-09-29/staging/fixture-name-run.json)
  found a wrong test-name expectation: Auth initialization populated the locked
  profile name from the fixture email. The new fixture now supplies its name at
  creation; no locked existing name or product rule was changed.
- Both unsuccessful runs have confirmed rollback, independent readback and zero
  residue. The SQL candidate stayed byte-identical through all three runs.
  These setup failures are retained as evidence, not counted as app defects or
  successful product runs.

## Approved activation and HTTP aftertest

[Activation receipt](verification/a06-synthetic-sharing-2026-09-29/activation/receipt.json)
records atomic application of the unchanged SQL, exact migration-ledger entry
and separate-connection readback. The locked fresh preflight matched the reviewed
baseline. Only the three intended function definitions and migration record
changed; captured policies, triggers, grants outside the candidate, flags and
buckets matched the tested state. Existing content, identities and MFA fingerprints
were unchanged. Applied schema fingerprint:
`e76547f012fc4e0c685c7b774b373e15c3b210a7f7ab9169cd6a612c70a83418`.

[HTTP/Storage results](verification/a06-synthetic-sharing-2026-09-29/http/results.json)
record **116/116 passing**, run `a1dda6fc-ecdc-4d6a-84b7-34a14877d18b`:

- Real password login for two ordinary member fixtures, no test administrator.
- Actual extracted app sender/reader handles four real and four synthetic share
  types. It strips the supplied image URL and shows current canonical titles,
  correct UUID/AI routes and valid image previews after reopening history.
- Both sender endpoints return the original exact receipt on retry. History
  matches the receipt's documented projection without its two send-only fields.
- Actual profile/event previews return the uploaded PNG bytes through Storage.
  Profile privacy blocks a new unauthorized signing request; hidden images have
  no legacy URL fallback. Existing private-message image handling still works.
- Invalid/missing/type-mismatched shares, untrusted image URLs, invalid reader
  inputs, anonymous access, private helper calls and direct-table bypass are denied.
- Private/hidden/deleted originals and expired services lose their clickable
  preview; new and retried sends are denied until restored. Original receipts
  survive restoration. Blocks and account-separated history remain enforced.
- Exact fixture cleanup is confirmed by the observer connection, including Auth
  sessions, profiles, media metadata/files, messages, content, service/payment
  test rows and consent records. Captured existing data and schema are unchanged.

The fixture actor was temporarily visible in staging so public-profile sharing
could be exercised. Only fresh fixture-owned data was changed. One simulated
zero-value service payment record was created and removed per run to satisfy
the existing listing guard; no payment provider was called or feature enabled.
Existing synthetic targets were not edited. Only the disposable sender wrote
test messages to them; no existing real user's account was used.

[Activation safeguards](verification/a06-synthetic-sharing-2026-09-29/activation/safety-results.tap)
pass 6/6; [HTTP probe safeguards](verification/a06-synthetic-sharing-2026-09-29/http/safety-results.tap)
pass 10/10. These are tooling checks, not extra app-readiness percentages.

### Aftertest expectation correction

The [initial HTTP run](verification/a06-synthetic-sharing-2026-09-29/http/receipt-expectation-run.json)
completed 108 checks, with 22 failed assertions from one wrong test comparison:
the history reader intentionally omits `clientMessageId` and `sourceActivityId`,
which a send receipt contains. The probe incorrectly compared the entire history
object to the entire receipt. No SQL or app change was needed.

The corrected probe captures the original HTTP send receipt, compares complete
retry receipts to it, and separately verifies the exact history projection.
Eight explicit projection checks bring the successful run to 116. A new local
guard rejects any other changed/missing history fields. Both HTTP runs removed
all their fixtures; the failed run is retained, not counted as a product pass.
An attempted nested-process output collector could not start its subprocess in
the local environment; direct safeguards were run successfully and their TAP
output saved instead. This was tooling, not an activation or aftertest failure.

## Compatibility and untested boundaries

The validated client and SQL must be released as a coordinated package.
The new client deliberately does not fall back to message-supplied URLs when
the new preview RPC is missing. Therefore shared-message history/sending is not
release-ready against the old server. Text-only messages do not need this RPC.

Old clients sending a preview URL will be refused by the new server. Previously
saved URL-bearing attempts cannot be silently rewritten to match a new payload:
receipt conflict handling preserves the draft rather than acknowledging different
content or creating another message. Existing stored URLs are not retroactively
removed, and unupdated clients are not covered by the new reader protections.

The rollback run used ordinary database roles and non-admin claims. The later
aftertest uses real JWT/HTTP and Storage bytes, plus actual extracted app functions
with a harness-supplied account wrapper. It is not an installed-app/UI test.
Fixture moderation state changes are direct database setup, not proof of every
moderation RLS path. Not claimed here: concurrent sessions, expiry of an already
issued image URL, native UI, media-v2/private-blur feature activation, or ordinary
non-AI chat share boundaries. No new flags are required or enabled. Public profile
images use the current legacy signing path; future media-v2 activation needs its
existing gated validation, not a bypass of Storage restrictions.

This package has no remaining H03 approval or staging activation/aftertest task.
The next A06 remainder is recorded only in `PLAN.md`: ordinary non-AI chat sharing
and the other explicitly uncovered boundaries. Do not repeat these delivered
tests without a relevant source or baseline change. A06 and M1 are not complete.

The historical [local source manifest](verification/a06-synthetic-sharing-2026-09-29/source-manifest.json)
is preserved, including its earlier plan/report hashes. Rollback-only staging
evidence and documentation identities from that delivery are in the
[staging source manifest](verification/a06-synthetic-sharing-2026-09-29/staging-source-manifest.json).
That manifest also preserves its earlier plan/report hashes; activation, aftertest
and current documentation identities are in the
[activation source manifest](verification/a06-synthetic-sharing-2026-09-29/activation-source-manifest.json).

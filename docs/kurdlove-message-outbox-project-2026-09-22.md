# Package 76: project-bound live message queues

Date: 2026-09-22. Part 1 remains open. No backend changes, real accounts/messages, commit/push or publication.

## Finding and change

The v1/v2 live outbox addressed records using only sender and recipient IDs. Reusing the same IDs against another backend could expose or retry a different project's pending messages. Matching user IDs do not prove project ownership.

- New v3 queue addresses contain the canonical backend identity, sender and recipient in a JSON tuple. Each envelope also carries the backend identity and is validated before use.
- Supabase identity is its configured HTTP(S) origin. Alternative API identity includes a provider prefix, origin and effective base path, using the existing API URL resolver. Provider, protocol, non-default port and API path differences remain isolated. Credentials, query/fragment URLs and invalid Supabase paths are rejected before storage access.
- Environment selection is captured at module load. A malformed API configuration does not crash the module import; queue operations fail closed. Ambiguous legacy ID delimiters, whitespace and oversized identifiers are rejected before storage access.
- New queues retain the existing stable message IDs, fingerprints, draft-generation bindings, confirmation markers and serialized mutation behavior. Confirming/clearing one project's item cannot operate on another project's queue address.
- Nonempty v2 records and all v1-only records remain untouched and block that conversation's load/prepare/confirm/clear operations. They are not guessed, silently migrated, discarded or automatically sent. The existing chat notice explains this in English and Sorani. This deliberately trades availability for protection against wrong-project replay.
- An existing valid empty v2 completion marker continues to suppress its stale v1 predecessor. Neither record is removed. Current scoped queues are still checked for unproven older data on every operation.

## Focused verification

- 31 new actual-source cases pass: two projects sharing account/recipient IDs, canonical URLs, distinct ports/protocols, invalid configuration, forged envelopes, provider and API-path separation, older queue quarantine, completion-marker preservation and the actual chat retry callback.
- The existing 38-case outbox suite is adapted to the v3 contract. Old migration-success expectations are replaced with explicit no-migration/no-mutation expectations; malformed data, stable retry IDs, lost acknowledgements, capacity and concurrency remain covered.
- 830 focused cases pass in total: 788 chat/export cases, 31 project cases and 11 account-isolation cases. These use isolated storage/session/transport fixtures, not production or physical phones.
- TypeScript and targeted ESLint pass without warnings. Implementation, production environment, package scripts (337 across 10 packages), master-runner regressions and write-concurrency checks pass. No fresh full master scan is claimed.
- Translation inventory: 729 files, 58,852 occurrences, 3,187 active user-visible sources, 409 dynamic patterns and 2,609 manual sources; zero registered missing sources. Dynamic coverage, active review and all 12 font contracts pass. This is not human language acceptance.
- A generated translation CSV initially encountered a Windows filesystem error; the retry passed. Package discovery initially hit sandbox access denial in a temporary font-tool directory; the approved read-only rerun passed without removing checks.
- Nine selected browser runs pass: three chat flows at 390x844 English, 360x800 English and 360x800 Sorani. The local mock API forces message-write errors and uses the ordinary API session-restoration path. Tests cover the visible legacy warning, preservation of old data/new draft, project-bound new queues, foreign data preservation and stable retry identity. Other scenarios were skipped.
- Initial browser runs used the older E2E access shortcut, which has no authenticated user ID and could not open the current chat. Rebuilding with authentication required and E2E disabled made the ordinary mock API session usable. No application auth guard was weakened.
- Browser fixture entry: `entry-924850d4fd0635a95ea748b2b0afc25a.js`. It targets the local mock API and must not be published, despite having E2E access disabled.
- Visually inspected `rork-2026-main/expo/.tmp/message-outbox-project/en-390x844/legacy-warning.png` and `ckb-360x800/legacy-warning.png`. The warning wraps within the viewport without covering the composer. The English image was captured before remote fixture avatars finished loading; this is notice-layout evidence, not full image-loading acceptance. The existing green general-notice style remains a broader polish item.
- Clean diagnostic JavaScript exports pass for web, iOS and Android with authentication required and demo/E2E access disabled, using the configured Supabase provider. Every platform entry contains `kurdlove:message-outbox:v3` and excludes both `kurdlove_access_state` and the mock API address `http://127.0.0.1:8295`. Output: `tmp/message-outbox-project-final`. These are not signed native builds or physical acceptance.
- Final entries: web `entry-16bdef4ff4675dc1823cb2af0fef4600.js`; iOS `entry-1196e908b7b4b5f372adde7b1a429540.js`; Android `entry-c18c3fa915a48cde3f3b295e3e36f958.js`. Whitespace checks pass.

## Remaining work

1. Provide an explicit, verified recovery/reconciliation flow for older projectless queues. Affected conversations remain blocked, including new manual sends. Do not advise users to clear storage or resend the old content with a new ID.
2. Project-bind active drafts, recovery copies, draft-deletion markers and other retained chat data. This package isolates only the live outbox; it does not make the entire chat storage project-safe. Account deletion and retention for scoped/legacy outbox records need their own ownership-aware review.
3. Custom-domain changes cannot automatically be assumed to identify the same backend. Cross-runtime atomicity, safe downgrade behavior and simultaneous old/new clients remain open.
4. Unknown active drafts, older ambiguous completions, attachment-only identity and shared-media ownership remain open. Existing send-generation safeguards are retained, not newly proven across projects for every store.
5. Authenticated staging, native process death, screen readers and physical iOS/Android acceptance remain untested. Existing Sentry organization/project configuration warning remains open.

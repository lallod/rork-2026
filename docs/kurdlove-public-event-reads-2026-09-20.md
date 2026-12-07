# KurdLove: account-bound public event reads, package 32

Date: 2026-09-20 (Europe/Oslo). Status: locally verified. No publication or whole-app acceptance.

## Finding And Fix

The public event list and detail reader used the global Supabase client, including account-specific attendance and media enrichment. They now require the initiating identity and use `withPublicationAccount` and its fixed-token client throughout the read. Account departure, including departure and return, invalidates the result.

- Ordinary event rows, attendance summaries, organizer records, cover assets, avatars and both existing media pipelines share the captured account. The own-event reader reuses the core row validator.
- Public rows require unique valid identifiers, valid dates/titles, undeleted state and approved moderation status. Detail rows must match the requested event; nonapproved detail remains limited to the organizer, while approved events still require a launch-ready organizer.
- Synthetic event activity and member engagement use the same captured client. Scoped activity responses reject malformed wrappers, mismatched types, wrong detail IDs and duplicate event IDs rather than silently dropping them. This is not complete validation of every optional event/media property or the synthetic engagement contract.
- List/search/shared-event callers explicitly pass the initiating user. Shared-event fetching waits for current-user loading to finish and a live identity to exist. Legacy HTTP and the separate admin reader retain their existing behavior.
- Mixed ordinary/synthetic sorting, visible-prefix pagination, category/search filtering and media-pipeline selection remain in place. No visual redesign or cache-key migration is included.

## Verification

- **153/153 new isolated actual-source checks PASS** for public list/detail reads, both media pipelines, account departure at each request boundary, departure/return, failures, missing or wrong initiating owner, invalid/mismatched rows, visibility, valid empty results and synthetic activity/engagement reads. Listener cleanup and fixed request identity are checked with an instrumented in-memory client.
- Existing event client checks (14), discovery pagination checks (8) and synthetic activity checks (105) pass. The master runner includes the new regression suite.
- Fresh normal web export PASS, with authentication required and demo/E2E access disabled. **71/71 signed-out route checks PASS**, zero route failures, on that rebuilt artifact. This verifies route access gates, not the authenticated content of all 71 screens.
- Post-export artifact pattern scan PASS over eight text files, including two JavaScript bundles; zero known secret values were available for comparison. Images/fonts, native binaries, Git history, runtime injection, arbitrary obfuscation, endpoint data flow and credential validity are outside that scan.
- **104/104 default local master stages PASS**, including TypeScript/lint and the earlier 90-case own-event suite; 34 other stages unrun. Completed `2026-09-19T23:22:02.844Z`, `completed: true`, `testSimulation: false`. Evidence: `tmp/master-scan/2026-09-19T23-15-06-349Z-1187ffc7/results.json`. These local tests do not establish live PostgreSQL/RLS, authenticated staging or native acceptance. No new authenticated visual check is claimed for this transport package.

## Remaining Work

1. Migrate public event query keys and every reader/writer/invalidation to account-scoped caches: events, search, shared events in chat, report, detail, creation and own-event actions. Current global keys can still reuse previously cached data without executing the newly bound reader. A separate actual-source probe confirmed identical list/detail keys for two different initiating identities (zero network requests); this is the next reproduced finding, not a passing safety test.
2. Guard screen-local lists, pagination, pending actions and callbacks against account/target/filter changes. Live RSVP still displays premature success; add immediate locks, confirmed-state UI, retained retry intent and separation of write success from cache-refresh failure.
3. Own-event deletion, post-create event hydration, categories and the admin/legacy HTTP paths need separate lifecycle/transport review. Preserve successful creation even if later hydration fails.
4. Complete optional payload/media and synthetic engagement contract review. Organizer avatars may be resolved before the launch-ready filter excludes that organizer. Existing page caps, capacity/date semantics and durable recovery are not closed here.
5. Other registered design, Sorani, staging, provider and physical iPhone/Android acceptance tasks remain open. P01/R01 are not complete.

No backend/SQL/RLS/RPC implementation, provider/admin/auth settings, real user records, commit/push, deployment or native build order changed. The single administrator and MFA are untouched.

## Evidence

Normal entry: `entry-8352c8ea8d062f91071634096605a9f2.js`, 8,198,041 bytes, SHA256 `AE0F27DC6A5BAB845A8EAA65AF485BE4403772F234D80427D87EF7537B158126`.

No commit was made: HEAD remains `69f658380854e2dad909d1345e044c22c5ed9fb8`. Backend paths `supabase` and `apps/web/app/api` have no changes. Scoped whitespace checks pass; preexisting unrelated edits are preserved.

The existing dev server 8098 (PID 18836) returns HTTP 200. Temporary test ports 8094/8095 are closed. Master timestamps use UTC, hence September 19 in the directory for this September 20 local run.

| Source (root-relative) | SHA256 |
| --- | --- |
| `rork-2026-main/expo/lib/api/events.ts` | `35FE5555BDAB5A1CDBE72B9E5F551A77A1383009B57841851FCED7EF551FC38F` |
| `rork-2026-main/expo/lib/api/syntheticActivity.ts` | `4E618F06ED2145BD2F9A716D37A7168313D13CBE263E781624B1FE9AC6FCB212` |
| `scripts/public-event-reads-check.cjs` | `F4BBF79FF8FEE9FA611592F6FDBD8E4A70345F241997AB936E107B9119E05FC7` |
| `scripts/own-event-reads-check.cjs` | `769A3D235128F6FFA163A69AB9A1E12654366EFEDC3A4984105113BD1B076484` |

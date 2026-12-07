# AI-Test Chat History, 25 September 2026

## Delivered Locally

The legacy AI-message RPC returns the oldest rows, capped at 500, and the previous app requested only 200. Long conversations could therefore hide the latest messages. A new versioned reader returns the latest 200 with an exact `hasMore` flag, then accepts a timestamp/UUID cursor for older pages. PostgreSQL microseconds and equal-time UUID ordering are preserved. Exact message lookup no longer depends on the latest window.

`supabase/migrations/202609250001_synthetic_message_history_pages.sql` is prepared, not applied to Supabase. It keeps the old reader unchanged and adds a partial history index. It derives the owner only from `auth.uid()`, requires an active real profile, uses the existing synthetic-profile visibility gate, filters deleted rows, and grants execution only to authenticated users. Raw-table access remains revoked. Invalid cursor pairs, unavailable profiles and missing authentication fail explicitly.

The client uses captured account credentials and foreground guards, validates the page envelope, participants, duplicates, boundary and exact target, and rejects stale results. The shared five-second latest-page / approximately one-minute loaded-history refresh also covers AI-test chat, using separate cache keys. Synthetic metadata accepts the existing SQL text representation as well as the previously accepted object representation; arrays remain invalid.

Only a missing versioned RPC (`PGRST202`) permits legacy fallback. The old endpoint is read with its maximum 500. Fewer than 500 rows prove completeness under that contract, so the client can select the newest page and safely page backward. Exactly 500 rows cannot prove completeness and produce an explicit server-update message in English and Sorani. Authentication, permission, transport and malformed-response errors never trigger fallback. No permanent capability cache prevents a newly activated reader from taking effect on retry.

This does not add automated AI replies, recipient read receipts, calls or new report-submission support. AI-test chat remains clearly disclosed and one-way. Exact lookup is only a read contract; the report backend still needs separate support before AI-message report targets can be considered complete.

## Evidence

- `scripts/synthetic-message-history-check.cjs`: 43/43 checks. Covers 451 timestamp-tied rows, legacy sizes 0 through 499, the ambiguous 500-row limit, exact old targets, malformed pages, foreign/deleted rows, invalid cursors, microseconds, missing-RPC versus other failures, account changes and leaving the screen during fallback.
- `scripts/synthetic-message-history-sql-check.cjs`: 29/29 checks using pinned development-only PGlite 0.5.8. Executes the actual migration, original message-table definition and original visibility/require-active helper SQL in memory. Covers role privileges, owner separation, deleted/hidden/missing rows, disabled pool/incomplete photos, limit clamps and stable cursor traversal. Also feeds actual PostgreSQL JSON through the actual client reader/pagination code. Auth claims, dependent table schemas and active-profile evaluation are fixtures. This is not full Supabase or production RLS acceptance.
- Initial selected scan: `tmp/master-scan/2026-09-25T10-25-17-064Z-f609b31f/results.json`, 12 PASS and one FINDING. Ten new assertions used strict cross-context array comparisons; the assertions were corrected to compare local arrays without changing app behavior. Language coverage, Expo TypeScript/lint, account isolation, history validation, foreground/send guards, receipts, images, pagination, refresh budget and automatic refresh passed.
- Corrected focused scan: `tmp/master-scan/2026-09-25T10-28-41-768Z-0977d30e/results.json`, 4/4 PASS. Additional regression scan: `tmp/master-scan/2026-09-25T10-31-02-433Z-974a3a93/results.json`, 7/7 PASS, including Supabase architecture/surface checks, voice/text handling, send acknowledgements and inbox handoff. These are selected scans, not full release acceptance.
- Final browser run: `tmp/synthetic-message-history-2026-09-25/results.json`, 2/2 PASS. English WebKit 390x844 and Sorani Chromium 360x844 exercise the AI RPC explicitly, load 451 messages, retain read position across retry with 4px movement, receive a new message through latest-only polling, revalidate older history after approximately one minute, hide stale messages after access failure, and recover on explicit retry. Both test the legacy 500-row update-required message and recovery after server activation. No page exceptions or document-width overflow. All remote requests are intercepted; no real account or remote write is used.
- The initial browser fixture incorrectly included an AI profile in the real-user query. Its server-update assertion failed. The fixture now respects the real-user filter and asserts the AI RPC was exercised; the complete run was repeated successfully. Screenshots and request logs accompany the final result.
- Normal local web/iOS/Android exports pass in `tmp/synthetic-message-history-native-export`. Web entry `0006f700fbcf924207ba1588eecbdf32`, iOS `708666d28dd05d2e2e61733e17ac1bc8`, Android `ff69d6fe2f49c23fb93bdf1a517902be`. These are bundles, not signed device builds. The existing missing Sentry organization/project warning remains.
- The scan-runner regression test passes. Local Expo preview was refreshed at `http://127.0.0.1:8098/welcome`; welcome-to-sign-in navigation was verified without entering credentials.

## Activation And Remaining Work

1. Review/apply the migration in the intended staging project, verify the PostgREST schema cache exposes the reader, and repeat with two real accounts, inactive/deleted accounts, disabled AI pools, long histories and revoked sessions. Deploy the index with the project's usual migration/availability controls. No migration was applied during this continuation.
2. Test private image/voice access, storage signatures, mixed media, native scrolling/keyboard and screen-reader order on real iPhone/Android builds. Browser viewports do not replace those tests.
3. Alternative API pagination/exact old-message contracts remain open. AI report submission and server send-idempotency/acknowledgement gaps remain open.
4. Loaded-history memory, periodic full refresh, media work and legacy fallback still scale with data. Old deletions outside the latest window may remain cached until full revalidation. This is not realtime deletion propagation or a fixed-cost history implementation.
5. Earlier local retention/project isolation, damaged-history recovery, old outbox migration and broader app/admin release gates remain open.

No production data changes, deployment, publication, commit or push were performed. Unrelated workspace changes were preserved.

## Reproduction

Run `node scripts/synthetic-message-history-check.cjs` and `node scripts/synthetic-message-history-sql-check.cjs` after installing the locked workspace development dependencies. Both are registered in the master scan as local-only.

For the browser run, build normal Supabase-authenticated web output with demo/E2E access disabled. Set `MESSAGE_HISTORY_DIST` to the output directory, `SYNTHETIC_MESSAGE_HISTORY=1` and `MESSAGE_REFRESH_BUDGET=1`, then run `node scripts/message-pagination-visual-check.cjs`. The test uses an ephemeral loopback server, blocks real remote requests, writes screenshots/results and closes its browsers/server.

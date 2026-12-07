# Alternative API Message History

Date: 2026-09-25. Status: implemented and verified locally, not deployed.

## Fixed

- The app no longer mistakes the alternative API's default latest 100 rows for a complete conversation.
- New authenticated `GET /api/messages/:recipientId/history` supports latest/older pages up to 200 rows, plus exact `messageId` lookup.
- Prisma selection intersects authenticated participants with timestamp/ID keyset boundaries, orders by both fields, and reads one extra row to determine `hasMore` exactly.
- Demo selection follows the same ordering and response contract. Deleting the cursor row does not break navigation.
- Exact lookup reaches messages outside the latest page; missing or foreign-thread IDs return no row.
- Existing participant availability, both-direction block checks, shared-preview visibility and read-receipt privacy are preserved. GET does not mark messages read.
- Database or preview errors return an error, never substitute demo messages.
- Client reads use captured credentials and reject stale account/foreground work, wrong page ownership, malformed data, crossed boundaries and incomplete legacy envelopes.
- API threads use their canonical peer ID in the client. This is a routing key, not a Prisma Conversation record ID. Confirmed new sends use that same key.
- Multi-page API chat now uses the existing latest-page refresh budget and explicit retry behavior.
- The old message GET endpoint remains unchanged for older app versions.

## Verification

- 99 new actual-source checks pass: API client connected to the extracted route, mock Prisma queries, demo rows, validation, exact lookup, privacy gates, interruption and head refresh.
- 10 actual local HTTP test groups pass in an isolated scratch store. Four new groups cover history; existing groups also check the new endpoint. No database or push delivery is enabled.
- 12 selected regressions pass, including message history/validation/pagination, refresh, foreground, receipts, send acknowledgement, AI history, TypeScript/lint and language coverage.
- Eight additional selected stages pass, including the new tests, runner policy, image/sending/inbox scope, and Supabase architecture/surface checks.
- API TypeScript build passes after the HTTP test additions.
- Six final-source mobile-browser scenarios pass: API history, ordinary Supabase history and AI history, each in WebKit English 390x844 and Chromium Sorani 360x844. External traffic is intercepted, never forwarded.
- API browser scenarios traverse 451 rows, retry older-page failures, add a new message through fast polling, confirm full-history revalidation, hide stale history after access failure, and recover explicitly. Read-position movement is four pixels in both runs.
- Normal web/iOS/Android exports pass. These are JavaScript/Hermes bundles, not signed binaries or physical-device acceptance.
- Local preview at port 8098 was restarted and checked: welcome page, sign-in navigation and no recorded browser errors. Initial browser navigation timed out during compilation; subsequent snapshot/navigation succeeded.

Evidence:

- `tmp/master-scan/2026-09-25T11-05-04-886Z-ba2b9293/results.json`
- `tmp/master-scan/2026-09-25T11-09-51-152Z-5e664ddb/results.json`
- `tmp/api-message-history-2026-09-25/results.json`
- `tmp/api-message-history-supabase-regression/results.json`
- `tmp/api-message-history-synthetic-regression/results.json`
- `tmp/api-message-history-normal-export/metadata.json`
- `tmp/api-message-history-preview.png`

The first API browser attempt correctly failed its provider assertion because Metro reused a Supabase transform. Rebuilding with `--clear` produced the actual API fixture bundle; both final API runs passed. The fixture now rejects Supabase traffic in API mode. Old failure artifacts remain for traceability.

Normal bundle identities: web `a10126dce9cb7a30bc9a69ae2ee83b58`, iOS `220925189bc3ceb5e9ab7a4a94691d95`, Android `3ce5bb94dba6335febe27a871a079eee`. API fixture web: `0c3d95475f7f13e8eee2ab77eaa3cd7f`.

## Activation And Remaining Work

1. Deploy and verify the API endpoint in an agreed test environment before distributing an API-configured app using it. There is deliberately no fallback from denied/missing/new-endpoint failures to the incomplete old endpoint.
2. Verify real Prisma/PostgreSQL execution with two test accounts, actual collation, existing aliases, blocked/private accounts and media. Local query mocks and the demo HTTP server do not prove production database behavior or performance.
3. Finish server-side send idempotency and conflict acknowledgement. The alternative API still ignores the incoming attempt ID during message creation; history pagination does not prevent duplicate sends after an uncertain response.
4. Activate the separately prepared AI history migration in staging and validate AI report submission, media and ownership there.
5. Bound full-history memory, revalidation and media-signing cost for very large conversations; a one-minute full refresh still scales with all loaded pages.
6. Review the existing match banner: it currently appears for any ordinary profile chat without checking a confirmed match, including at a partial history boundary. Review older-error visibility after scrolling as well; the error can sit partly above the current viewport.
7. Keep physical iOS/Android scroll anchoring, keyboard/safe areas, accessibility reading order, process interruptions, real-provider checks and the broader app/admin release plan open.

Sentry still warns about missing organization/project configuration. No schema migration, production data change, commit, push, OTA update or publication was performed in this continuation. This focused evidence is not a fresh full-repository audit or final release approval.

# Chat Refresh Budget, 25 September 2026

## Delivered Scope

Ordinary Supabase chat no longer reloads every open history page every five seconds. A single loaded page keeps the existing five-second refresh. With multiple pages open, a separate five-second query reads the latest 200 messages, while complete history revalidation targets a 60-second interval. Foreground return, explicit retry and existing invalidations can still cause a complete refresh.

The clock for complete revalidation is recorded by the history fetch, not by cache updates. Frequent new-message updates therefore cannot postpone the old-history check indefinitely. This is a reduction in repeated work, not a constant-cost solution for arbitrarily large loaded histories.

Recent rows are reconciled only across a proven overlapping timestamp/ID boundary. New messages, changed receipts and deletions within that window are applied without duplicates. Older loaded rows remain cached until complete revalidation. A full, non-overlapping response cannot prove continuity: the screen fails closed and offers the existing explicit retry instead of silently omitting the missing range.

The head response cannot overwrite a send, receipt, older-page load, cache replacement/removal or full refresh that occurs while it is in flight. An older-page error cannot be cleared by that response. Account, route, focus and foreground guards remain in force; the underlying transport still validates participants and private-media access. Latest-read failures hide stale messages and stop polling until retry. No new user-facing strings or design changes are introduced.

## Evidence

- `scripts/message-refresh-budget-check.cjs`: 39/39 cases pass. Includes 451 and 20,000 cached rows, one 200-row head transport call, cursor continuity, microseconds, recent deletions, receipts, concurrent cache writes, departure, preserved older-page errors, query enablement and real infinite-query full refresh of a deleted old row.
- Initial selected scan: `tmp/master-scan/2026-09-25T10-00-50-890Z-8f44fa89/results.json`, 14 PASS and one lint ERROR. The timer's clock read was moved into fetch-result metadata, avoiding an impure-function diagnostic in the component query configuration.
- Final-source scan: `tmp/master-scan/2026-09-25T10-04-45-326Z-777d9ea7/results.json`, all six selected stages PASS: language coverage, foreground guards, pagination, refresh budget, automatic chat refresh and Expo TypeScript/lint. This is not a full-repository release scan.
- Final normal JavaScript exports for iOS, Android and web pass at `tmp/message-refresh-budget-native-export`. Web bundle: `entry-e63f76e56d9c1743d5f2b23927304cb8.js`; iOS: `entry-65ae37856f5a69fb35a5dacafc9a5703.hbc`; Android: `entry-964ed31e05337333a99e40ab63afd834.hbc`. The normal web output at `rork-2026-main/expo/dist` has the same web bundle. These are not signed builds or store acceptance. The existing missing Sentry organization/project warning remains.
- Final-source browser verification: 2/2 PASS in `tmp/message-refresh-budget-2026-09-25/results.json`. English/WebKit (390x844) and Sorani/Chromium (360x844) load 451 messages, retain position across older-page retry (4px movement), receive message 452 through the latest-only poll, avoid older-page reads during the fast polling window, perform a full refresh after about one minute despite continuing head updates, stop after a latest-read failure, and recover through explicit retry. Both have zero page exceptions and no document-width overflow. Screenshots and request timestamps are recorded beside the result. Browser fixtures intercept all external requests; they do not exercise real Supabase policies or write production data.
- The local Expo preview at `http://127.0.0.1:8098/welcome` was refreshed and verified through Login to `/auth?mode=login` at 390x844, with no page exceptions, submitted credentials or external traffic. The scan-runner regression test and scoped whitespace check also pass.

## Remaining Boundaries

1. AI RPC and alternative API pagination/report-target contracts remain open and unchanged.
2. Periodic full refresh, membership discovery, loaded-history memory and media signing still scale with the data involved. Server change events/delta reads and a measured device/network budget remain follow-up work. The 20,000-row source test does not establish mobile rendering performance at that size.
3. Old messages deleted outside the latest 200-row window can remain visible until a successful full refresh. This is not realtime deletion propagation.
4. A large burst without any overlap requires explicit retry/full history revalidation; it does not silently stitch unproven ranges together.
5. Real RLS/private-media/account separation, native keyboard and scrolling, screen-reader order, mixed media and physical iPhone/Android acceptance remain open.
6. Earlier server idempotency, older outbox recovery, storage retention/project isolation and broader app/admin release gates remain open.

No backend changes, migrations, production writes, deployment, publication, commit or push were performed for this continuation. Existing unrelated work was preserved.

## Reproduction

Run `node scripts/message-refresh-budget-check.cjs`. Build a normal Supabase-authenticated web export, with demo/E2E access disabled, then run `scripts/message-pagination-visual-check.cjs` with `MESSAGE_REFRESH_BUDGET=1`. It serves the local build on an ephemeral loopback port, checks English/WebKit at 390x844 and Sorani/Chromium at 360x844, waits through periodic history revalidation, and closes both browsers and its server. Evidence is written to `tmp/message-refresh-budget-2026-09-25/`.

Design reference: [TanStack's infinite-query refetch behavior](https://tanstack.com/query/latest/docs/framework/react/guides/infinite-queries). This library behavior was also checked against the installed QueryObserver and the rendered app.

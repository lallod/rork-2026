# Active Performance and Concurrency Report

Verified: 2026-08-02

## Scope

This report covers the active Expo app, authenticated Supabase REST reads, and public-schema foreign-key index coverage. It does not claim native rendering performance, high-volume write safety, or long-duration production capacity.

## Fixes

- Replaced per-profile social-list hydration with one bounded profile query plus six batched enrichment queries.
- Limited follower, following, and accepted-connection reads to 80 rows per request.
- Added bounded reads for chat history, conversation summaries, unread scans, message requests, comments, saved items, dating-action history, events, questions, answers, service providers, and reviews.
- Added and applied migration `202608020006_foreign_key_performance_indexes.sql`.
- Added 60 leading indexes for public foreign keys used by deletion, moderation, social, messaging, event, service, payment, media, and push workflows.
- Corrected the performance scanner so an index only satisfies a foreign key when the foreign-key columns are the leading index columns.

## Live Results

`pnpm supabase:target:read-load-smoke` used three existing private QA accounts, ten rounds, seven read surfaces, and 21 concurrent requests per round.

| Surface | Requests | Failures | p50 | p95 | Max |
| --- | ---: | ---: | ---: | ---: | ---: |
| Profiles | 30 | 0 | 93 ms | 278 ms | 306 ms |
| Feed | 30 | 0 | 83 ms | 285 ms | 292 ms |
| Events | 30 | 0 | 81 ms | 289 ms | 311 ms |
| Questions | 30 | 0 | 81 ms | 294 ms | 300 ms |
| Services | 30 | 0 | 81 ms | 270 ms | 274 ms |
| Notifications | 30 | 0 | 82 ms | 282 ms | 309 ms |
| Conversations | 30 | 0 | 85 ms | 282 ms | 289 ms |

Total: 210 authenticated read-only requests, zero failures, zero timeouts, and zero rate-limit or server errors. Every scenario stayed below the 1,500 ms p95 gate.

The post-migration catalog scans report:

- local migrations: 95
- applied migrations: 95
- remaining migrations: 0
- public foreign keys without a supporting leading index: 0

The full active app gate also passed after these changes, including the production admin build, Expo TypeScript and lint checks, all registered routes, and 77 of 77 authenticated browser interaction scenarios at a 390 by 844 mobile viewport. The browser run reported no console errors, page errors, or horizontal overflow.

## Remaining Proof

- Concurrent write-conflict behavior for likes, swipes, matching, comments, RSVP capacity, message requests, and moderation transitions.
- Interrupted upload, retry, idempotency, and orphan cleanup under weak mobile networks.
- A longer soak test with realistic pauses and mixed reads/writes.
- Native frame rate, memory, cold start, background/resume, and low-memory behavior on physical iOS and Android devices.
- Capacity targets based on actual launch traffic and the selected Supabase plan.

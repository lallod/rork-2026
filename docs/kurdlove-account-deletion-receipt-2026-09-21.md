# Account deletion acknowledgement, package 43

## Scope and findings

The active app accepted any truthy `data.deleted` from both deletion transports. The alternative API also returns `userId`, but the app did not verify it before clearing its auth token.

Read-only inspection of `supabase/functions/delete-account-soft/index.ts` and `202607300003_account_deletion_digest_schema.sql` confirms that the Supabase response describes an accepted deletion request. The RPC hides the profile, disables push devices and schedules processing after 30 days. `deleted: true` alone does not mean physical erasure. The edge function separately reports whether global session revocation succeeded.

## Implemented

- Supabase requires an exact boolean acknowledgement, UUID request ID, recognized requested/completed status, parseable ordered request/scheduled timestamps and a boolean session-revocation result.
- A false session-revocation result is not confused with failed profile hiding: the existing account-bound sign-out still runs.
- The alternative API requires `deleted === true` and the exact initiating user ID.
- Invalid responses cannot trigger purchase disconnect, sign-out or API-token clearing. Existing account-departure and delayed-response protections remain in place.
- Existing audit fixtures now model the real response contract. The new isolated suite is included in the local master-runner stage inventory.

## Verification on this source

- New acknowledgement suite: **50/50 PASS**.
- Existing remaining-work audit probes: **26/26 PASS**.
- Auth mutation safety: **57/57 PASS**.
- Client session races: **18/18 PASS**.
- Local event recovery: **63/63 PASS**.
- TypeScript, lint, i18n, package-script integrity (310 scripts), master-runner regression tests and `git diff --check`: PASS.

These are local source/fixture tests, not real account deletion, a fresh full master scan, browser screenshots, native exports or physical acceptance. The i18n check reports 3,111 classified active user-facing sources with zero missing; that is not human linguistic acceptance.

## Deliberately still open

No automatic journal, encryption-key or final-image deletion was added. Neither normal logout nor a local moderation request establishes final account deletion. The existing recovery data remains unchanged by this package.

Next implement an owner/project-scoped local cleanup lifecycle with durable acknowledgement/retry, explicit handling of accepted versus completed deletion, protection against late writers and replacement accounts, and failure reporting that does not claim a server deletion was rolled back. Include event, story and verification journals, not only one store. Determine device-key and media retention separately; do not remove shared or still-referenced files. Cold-start/reinstall, session revocation during the request and live staging remain acceptance gaps.

No backend modification, migration, account mutation, commit, push or publication occurred.

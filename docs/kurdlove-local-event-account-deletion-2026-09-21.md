# Local event recovery deletion, package 44

## Implemented

Accepted account deletion now initiates local event recovery cleanup for the original owner and project on both auth transports. This deliberately follows the server's accepted deletion request, not a claim that the 30-day server erasure process has finished. Ordinary logout, profile deactivation and local moderation requests do not invoke this cleanup.

- The scope is captured before the deletion request; a replacement account is not cleaned or signed out by the old response.
- A separate durable deletion marker is written before removing the recovery payload. Its key contains a SHA-256 owner/project identity; its value contains no draft or photo content.
- The native device-bound encryption key is removed after the payload is replaced. A failed key removal can retry after restart.
- A marker blocks subsequent recovery reads and writes. It cannot be overwritten by an older payload write in another runtime. A later maintenance pass erases such a late payload again.
- Same-runtime operations share a queue. Key derivation is also shared so async hashing cannot reorder retain/discard calls.
- Failed cleanup remains queued in memory; durable markers are retried at startup, foreground and web reconnect. The root effect catches maintenance failures and unregisters its listeners.
- Storage errors during local cleanup do not report an already accepted server deletion as failed or prevent the existing sign-out path from continuing after rejection.

No final image file, saved event, story journal or verification journal is deleted by this package. The marker is permanent; a genuinely new account has a new identity.

## Verification

- **51/51** new isolated cases PASS, including actual auth/journal integration, real root-effect callbacks, owner/project isolation, malformed and lost responses, storage/key failures, cold reload, late writes and normal logout preservation.
- **238** focused regressions PASS: 63 recovery, 42 native cover cleanup, 50 deletion receipt, 26 existing audit probes and 57 auth mutation checks.
- **15/15** browser scenarios PASS on final source, using the real recovery screen and web journal with isolated providers/storage. No browser errors or outbound requests. Narrow Sorani dark-mode screenshot reviewed; the English event title is intentional user content.
- TypeScript, lint, i18n (3,111 classified active user-facing sources, zero missing), package-script integrity (311 scripts), master-runner regression tests and `git diff --check` PASS.
- Final local `expo export --platform all --no-bytecode` PASS for web, iOS and Android in `tmp/local-event-deletion-final`. Earlier per-platform exports preceded the last ordering fix and are not the final artifact.

These are local exports and fixtures, not signed native builds, live account deletion or physical acceptance. No new complete master scan or full normal-route matrix was run. Sentry still warns about missing organization/project configuration; actual monitoring delivery remains unverified.

## Remaining and limits

1. Story recovery has multiple per-request entries and needs its own guarded lifecycle.
2. Verification recovery currently keys only by user ID, not project. Resolve project isolation and legacy entries without silently discarding uncertain requests before connecting deletion cleanup.
3. If storage cannot persist even the deletion marker and the process dies before an in-memory retry succeeds, the cleanup intent is not durable. A server-backed acknowledgement/reconciliation path and user-visible pending-cleanup state remain necessary. A storage operation that never settles can also delay the deletion caller; bounded waiting is still open.
4. Separate markers prevent future recovery after a late cross-runtime payload write, but are not a transactional cross-process filesystem lock or immediate proof of byte erasure. An already mounted draft is not retroactively erased from another runtime's memory.
5. Cover files, saved local events, other drafts/caches, backup/reinstall and final server erasure remain separate work. No claim of complete device/account erasure is made.

No backend changes, migration, real account mutation, commit, push or publication.

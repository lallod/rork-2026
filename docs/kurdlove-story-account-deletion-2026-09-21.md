# Story recovery deletion, package 45

## Implemented

The Supabase account-deletion flow now captures the original project/account scope and, after a validated accepted receipt, retires that scope's story recovery journal. This is local privacy cleanup following accepted deletion, not proof that the server's deferred erasure process is complete. The alternative API does not use the Supabase-only story journal and leaves it alone.

- A separate durable marker blocks reads, new retention and publication recovery after deletion. Normal logout and ordinary selected-attempt removal do not set it.
- All same-runtime story journal operations serialize by captured project/account. Concurrent conflicting retains cannot overwrite the first record, and identical retains keep the original timestamp.
- Record parsing and queued operations use the project captured before awaiting storage rather than reading a potentially changed project later.
- Cleanup only removes exact UUID request keys for the captured scope. Corrupt payloads at those owned keys can be removed; unfamiliar suffixes, other stores, other accounts and other projects remain untouched.
- Durable markers allow cleanup retry at startup, foreground and web reconnect. Late payload writes from another runtime cannot replace the marker; a later sweep removes those payloads.
- Event and story cleanup start together after accepted Supabase deletion. Auth waits at most five seconds for local cleanup before continuing its account-bound sign-out; failed or still-running operations retain their existing retry state. This also bounds event cleanup in the alternative API path.

No remote story, uploaded photo or verification record is erased by this change. The local marker contains version/deletion state; its storage key retains the existing project's origin and user UUID. It is not anonymous metadata or proof of full-device erasure.

## Verification

- **31/31** new isolated cases PASS: restart, storage failures, lost marker acknowledgement, late writes, same-ID concurrency, malformed scopes, owner/project isolation, actual auth/journal integration and bounded waiting.
- **308** focused regressions PASS: 51 event-deletion, 50 receipt, 57 auth mutation, 26 audit probes, 44 story journal, 38 story upload and 42 direct-story recovery cases.
- **24/24** recovery-notice browser combinations PASS (320/360/390 widths, English/Sorani, light/dark, pending/error), plus busy/read-error/hidden-state checks. No page errors or outbound requests. The narrow Sorani dark error screenshot was reviewed.
- TypeScript, lint, i18n, implementation/auth-provider integrity, package scripts (312), master-runner regressions and `git diff --check` PASS.
- Final local web/iOS/Android JavaScript exports PASS in `tmp/story-deletion-final`. These are not signed native builds or physical device acceptance. Sentry still reports missing organization/project config; delivery is not verified.

The browser suite tests the real notice with fixture provider state, not live account deletion or the complete app. No fresh full master scan or normal-route matrix was run.

## Next and limits

1. Verification attempts still use user-only storage keys. Introduce project isolation and a deliberate legacy reconciliation path before adding deletion cleanup. Do not silently migrate ambiguous old requests to an arbitrary project or drop uncertain submission IDs.
2. A total storage failure before any marker can be persisted still leaves retry intent only in memory. Process death at that point requires server-backed reconciliation and visible pending-cleanup status, which are not implemented here.
3. Markers prevent subsequent recovery but cannot erase a draft already held in another runtime's memory or instantly remove all late bytes. Same-runtime queues are not cross-process transactions. Cross-runtime conflicting active retention remains a separate concern.
4. Unrecognized local keys, media files, other caches/drafts, backups/reinstall and final server erasure remain open. Do not mark complete account/device erasure as done.

No backend or provider changes, real account mutation, migration, commit, push or publication.

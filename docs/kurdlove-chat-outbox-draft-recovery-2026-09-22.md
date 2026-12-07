# Package 64: Live outbox acknowledgement and draft recovery

Date: 2026-09-22. Part 1 remains open. No backend change, publication, commit or push.

## Delivered

- Every edited draft has a persisted random generation. Existing version-1 text records remain readable and are upgraded before a bound live send.
- Live text attempts bind their payload and stable message ID to the exact account, conversation, share-context scope and draft generation. An intentional new draft with identical words does not reuse an older attempt ID.
- Server acknowledgement is recorded in the local outbox before retiring the draft or releasing the attempt. Confirmed attempts can be cleaned after restart without retransmitting them.
- Automatic recovery clears only the originating generation. New typing, including editing away and back to the original words, is retained.
- Mounted composers reconcile an automatic clear without becoming stale writers. A retirement marker in the existing draft record permits reconciliation when storage succeeded but the subsequent account check failed.
- Storage failures retain the confirmed attempt for retry. A lost acknowledgement before the receipt is durable still retries the SAME message ID; this relies on the existing server idempotency contract, not an exactly-once transport guarantee.
- Unbound legacy attempts cannot clear drafts. A new bound attempt with identical payload waits until that legacy attempt is recovered, rather than guessing ownership and creating a duplicate.
- Existing draft deletion covers generation/retirement metadata because it stays in the same owned record. Invalid, foreign and corrupt records remain untouched.
- The legacy-pending warning has a Sorani translation. Existing attachment retries also honor persisted confirmation.

## Verification

- 36 new isolated tests exercise the actual draft/outbox modules and actual chat callbacks, with injected storage failures and fresh module runtimes.
- 323 existing focused tests pass: finalization 29, composer 23, image/account 61, voice/text 43, draft persistence 27, draft deletion 42, local storage 28, local restart 32, outbox 38. Total: 359.
- 11 additional account-isolation checks pass.
- TypeScript, lint, implementation integrity, concurrency markers, package-script integrity and scan-runner regression tests pass.
- Language inventory: 721 files; 3,125 active user-visible sources; 410 dynamic patterns; zero missing translations. This is NOT human Sorani proofreading or native glyph acceptance.
- Three local/demo browser flows pass on the final source at 390x844 and 360x800: draft persistence/storage feedback, stable local send ID across reload, and stored message retained when draft clearing fails. Fixture web bundle: `entry-d5566c52742f252de2e4b5fad2424d87.js`.
- Clean JavaScript exports for web, iOS and Android pass with required auth enabled and demo/E2E auth disabled. Output: `tmp/chat-outbox-draft-recovery-final`. These are diagnostic JS exports, NOT signed installable native builds or publication approval.
- Final bundles: web `entry-e343695b8095f0c164c60149ed31de9f.js`, iOS `entry-bf20ee34dd36af490304e532a0310710.js`, Android `entry-6a4acd8ec78952a7b9f5afd4cf6cf736.js`. All contain the recovery implementation and exclude the fixture-auth storage marker.
- The initial inventory run encountered a Windows compressed-report write error; targeted decompression of `translation-scanned-files.csv` and a fresh complete run passed. No report contents were manually rewritten to force a passing result.

All transport in the new tests is substituted. No real messages are sent and no real account is deleted. Fresh module runtimes simulate restart; they do not prove native process-death behavior. Local/demo browser fixtures are test-only and must not be published.

## Still Open

1. Persist consumption/migration of one-time share context across a full restart, including newer text retained in the same route. Exact scope binding is implemented; complete route-context retirement is not.
2. Apply durable acknowledgement/generation linkage to the local/demo journal. Its existing stable retry ID remains content-based; the old cleanup/new-identical-message ambiguity is still open there.
3. Provide explicit recovery controls for unreadable/conflicting drafts and unresolved legacy attempts. Do not silently reset private data.
4. Resolve cross-runtime/tab writes, retention/project isolation, other draft types/story replies, and remaining native image ownership/lifecycle work.
5. Run approved real-backend, signed iOS/Android and physical-device acceptance later. Sentry organization/project configuration remains outside this delivery.

Next implementation: share-context consumption and local/demo acknowledgement linkage, with crash-point tests before broadening acceptance.

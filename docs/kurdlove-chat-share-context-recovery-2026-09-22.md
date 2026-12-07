# Package 65: One-time chat sharing after restart

Date: 2026-09-22. Part 1 remains open. No backend changes, publication, commit or push.

## Delivered

- Persist consumption of a shared post, profile, event, service or seeded introduction in the owned draft record. Reloading the same conversation context does not attach it again.
- Keep the route context stable after sending so subsequent typing remains reachable after reload. Each explicit new share receives a fresh intent ID, including an intentional repeat of the same content. Legacy scope keys remain compatible.
- Derive outgoing context from persisted and current-session state before sending; do not depend on a later effect to suppress an old attachment.
- Image and voice sends can acknowledge context without clearing composer text. Live outbox receipts retain this distinction and survive a failed draft write.
- Do not mark context consumed in the active composer before its storage commit succeeds. A failed commit retains the original retry payload and identity.
- Reconcile older confirmations without deleting newer text. A stored local message is not rolled back merely because the subsequent context write failed.
- Existing account-deletion ownership covers the new metadata. Malformed metadata is preserved and blocked rather than silently reset.

## Verification

- 36 new share-context checks pass, including actual routing and chat callbacks with injected storage/transport failures and fresh module runtimes.
- 359 prior focused checks pass: outbox/draft recovery 36, send finalization 29, composer retry 23, image/account 61, voice/text 43, draft persistence 27, draft deletion 42, local storage 28, local restart 32 and outbox recovery 38. Total: 395.
- 94 additional local-event visibility checks pass. Their outdated chat fixture now supplies the new callback dependencies and throws if unsupported paths are unexpectedly invoked.
- TypeScript, lint, implementation integrity, frontend production environment, package-script integrity (327 scripts across 10 packages) and scan-runner regression checks pass.
- Language inventory: 722 files; 3,124 active user-visible sources; 409 dynamic patterns; zero missing translations. This is coverage, not human Sorani proofreading or native glyph acceptance.
- Four local/demo browser flows pass at both 390x844 and 360x800: one-time sharing across reload, local send recovery, draft persistence/storage feedback, and retaining a stored message when draft clearing fails. 115 unrelated cases were skipped, not passed.
- Browser fixture bundle: `entry-bfd21f669c498b4310f703baa2e9cbc1.js`. Screenshots are under `rork-2026-main/expo/.tmp/chat-share-context/en-390x844/` and `en-360x800/`: `before-send.png`, `after-reload.png`, `new-intent.png`.
- Clean JavaScript exports pass for web, iOS and Android with required authentication enabled and demo/E2E authentication disabled. Output: `tmp/chat-share-context-final`.
- Bundle IDs: web `entry-95c75cbd0ce7ca49653e562f2e9a3a42.js`, iOS `entry-5980015668c81f7461f96b75a037058f.js`, Android `entry-02492a01cebccf3b8deeebe95d6371eb.js`. Each contains context recovery and excludes the fixture-auth storage marker.
- An initial language inventory run hit a Windows compressed-report write failure. Decompression and a complete rerun passed without manually modifying report contents. Package/runner checks initially hit sandbox access/process restrictions and passed with the required local execution access.

The browser uses synthetic local data; injected transports do not send real messages. These diagnostic JS exports are not signed native builds. No real account was deleted. Native process death and physical-device behavior remain untested. Test-auth browser output must not be published.

## Still Open

1. Durable acknowledgement and draft-generation linkage in the local/demo attempt journal. Its content-based ID still has a cleanup/new-identical-text ambiguity.
2. Cross-route draft retrieval/migration: reopening the same intent preserves text, but opening a plain conversation does not merge drafts from old share intents. Ambiguous legacy completion records without consumption metadata cannot safely be inferred as consumed.
3. Explicit recovery controls for conflicting/unreadable drafts and unresolved legacy attempts; cross-runtime coordination, retention/project isolation, story replies and remaining image ownership work.
4. Approved real-backend acceptance, signed native builds and physical iPhone/Android tests. Sentry organization/project configuration still warns during export.

Next implementation: local/demo acknowledgement and generation linkage with restart and lost-write-acknowledgement tests. Part 1 is not complete.

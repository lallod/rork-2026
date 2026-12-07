# KurdLove: chat image and sender safety

Package 55, 21 September 2026. Part 1 remains in progress.

## Implemented

- Chat image selection has a synchronous duplicate-press lock and an initiating conversation lifetime. The guard includes account, resolved recipient, service thread, synthetic mode, blocked state and navigation focus. A replacement lifetime cannot revive a prior picker.
- The guard is passed into shared image selection, checked before/after upload and attachment submission, and suppresses stale notices, cache writes and scrolling.
- Attachment outbox retries check the current eligible conversation before reading, sending and handling results. Existing client message IDs are retained; ambiguous completion does not create a replacement ID.
- Message sending now requires the initiating sender ID at every active call site, including story replies. Supabase uses the existing captured-token publication client; the alternate API validates the initiating user with its captured token and explicitly uses that same token for the POST. Neither transport silently adopts a replacement login.
- Supabase chat image byte conversion, storage, metadata and private URL signing share a captured account. The alternate API image upload accepts the validated account headers and guard, including a check after image conversion.
- Existing database RPCs, schema, policies, admin and deployed providers are unchanged. No remote objects are blindly deleted on ambiguous completion.

## Fresh Checks

547 isolated behavior checks passed:

| Suite | Checks |
| --- | ---: |
| Chat image/account safety, new registered suite | 61 |
| Local event visibility and shared-chat context | 94 |
| Synthetic comment mutations | 116 |
| Synthetic comment reads | 143 |
| Profile image lifecycle | 70 |
| Shared image safety | 63 |

The new suite exercises real source callbacks and the actual account-capture/publication helpers with in-memory transport/storage fixtures. It covers current success, cancellation, duplicate presses, stale selection/upload/outbox/send/clear, failure feedback, both HTTP transports, synthetic RPCs, token replacement, sign-out/back and late signing. It is not an RLS or physical-device test.

Two query-observer checks also pass for automatic thread/conversation refresh. TypeScript, lint, implementation/media integrity, 317 package scripts across 10 packages, and master-runner self-tests pass. Runner self-tests are not a full master scan. Sandbox read/spawn restrictions required approved retries for the two tooling checks.

Sorani coverage reports 3,120 active user-visible entries and zero missing; active language classification passes. This does not establish linguistic correctness or native shaping.

The initial export detected an unsupported direct React Navigation import. It was replaced with Expo Router's own `useIsFocused`, without disabling the compatibility check. Final exports in `tmp/chat-image-account-final` pass:

- Web: `entry-45688e2bb347d19559a6159636861473.js`.
- iOS: `entry-8703151348c21ba8c6846bf0e6f251fa.js`.
- Android: `entry-32ed2eb124b4b681e0d577eb8bd236c2.js`.

Existing Sentry organization/project configuration warning remains. Exports are unsigned JavaScript, not store binaries or physical acceptance.

## Still Open

- Voice recording, permission, upload and recorder disposal require their own complete lifetime review; shared attachment submission is guarded, but the audio uploader is not covered by this package.
- Text composer/story-reply late UI effects and same-render duplicate submission still need a dedicated pass, although their sender transport is now pinned.
- Successfully transferred previews, orphaned uploaded media, durable local attachment copies and shared final-image ownership remain separate work. This change does not prove that remote or local final media can safely be deleted.
- Local optimistic message-cache rollback and concurrent outbox/send/retry behavior need broader concurrency verification. Account/conversation guards alone do not make all queue operations atomic.
- No fresh full master scan, browser visual matrix, authenticated two-account staging or physical iPhone/Android test in this package. Navigation focus with real system photo dialogs must be tested on devices.
- No backend changes, commit, push or publication.

See [three-part execution plan](../PLAN.md#execution).

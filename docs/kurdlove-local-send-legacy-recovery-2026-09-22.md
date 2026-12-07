# Package 67: explicit legacy local-message recovery

Date: 2026-09-22. Scope: local/demo chat only. Part 1 remains open.

## Delivered

- Readable saved attempts without draft bindings are shown for review, one at a time, with a remaining count and an explicit retry action. Unconfirmed attempts are never automatically sent.
- Retry uses the reviewed operation ID and the exact stored payload. Changed payloads, foreign senders, bound attempts and stale account/conversation contexts are rejected.
- An already stored message retains its order and read state. Retry cannot overwrite conflicting content with the same ID.
- Confirmation is persisted before attempt cleanup. A cleanup failure can be retried without another delivery. Existing lost-write-ack reconciliation remains in use.
- The current draft is neither captured nor cleared by legacy recovery, including when it has the same text. Sending that draft later is a separate intentional action.
- Saved shared events are rechecked against current local event visibility before delivery. Unavailable content keeps the saved attempt intact.
- Unreadable records display a reload/error state without a send action. Reload does not silently reset storage.
- Recovery controls and feedback have Sorani translations. User-authored message previews are not translated.

## Evidence

- 478 focused regression checks passed, including 37 new legacy-recovery checks; an additional 94 local-event-visibility checks passed.
- Seven selected local browser flows passed at both 390x844 and 360x800 in English. The two new recovery flows also passed at 360x800 in Sorani. Unselected flows were skipped, not passed.
- Browser checks covered an unsent legacy attempt, an already stored message, unchanged current draft bytes, stable IDs/read state, and unreadable-storage preservation.
- Screenshots are under `rork-2026-main/expo/.tmp/local-send-legacy-recovery/{en-390x844,en-360x800,ckb-360x800}/`: `before-pending.png`, `after-pending.png`, `before-stored.png`, `after-stored.png`. English and Sorani previews were visually inspected; recovery and composer controls fit without overlap.
- TypeScript, targeted lint, implementation integrity, master-scan runner tests, package-script integrity (329 scripts across 10 packages), and frontend production environment checks passed.
- Automated language coverage: 723 files, 58,388 occurrences, 3,133 active user-visible texts, 409 dynamic patterns, zero missing translations. This does not replace human Sorani proofreading.
- Diagnostic JavaScript exports passed for web, iOS and Android with authentication required and demo/E2E access disabled. All three contain `retryUnbound`; none contains the `kurdlove_access_state` test-auth marker.

Final entry bundles:

- Web: `entry-9bb48eeb3d3978b18d4f3f35f4b630d4.js`
- iOS: `entry-599839f06abe292209b9ac9084242fb9.js`
- Android: `entry-485ed2d4178caf340f542fba81e91baa.js`

The separate browser fixture bundle was `entry-48b2fc5885402d2b2d929ae1bf81c748.js`; it includes test authentication and must not be published. Final diagnostic output is in `tmp/local-send-legacy-recovery-final`. These exports are not signed native installation builds. Sentry still warns about missing organization/project configuration.

## Remaining

1. Retrieve/migrate drafts between a shared-content route and the plain conversation without losing their context or duplicating sends.
2. Provide explicit resolution for corrupt/conflicting records or unavailable saved shared content. This package preserves and blocks them; it does not add discard/export/cancellation actions.
3. Bound attempts are intentionally excluded from this legacy panel. Unbound attachments retain their existing content-based attempt identity until explicit recovery; physical file availability is not verified here.
4. Cross-runtime writes, retention/project isolation, remaining local-data deletion cases, durable story flows and transferred-image ownership still require work.
5. Physical iPhone/Android tests, signed native builds, live backend acceptance and Sentry configuration remain separate gates.

No backend changes, real-account mutations, commit/push or publication were performed for this package.

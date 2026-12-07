# Chat Presentation And History Feedback

Date: 26 September 2026. Local app changes and isolated verification only.

## Changes

- A profile or conversation no longer implies a dating match. The introduction requires a validated active match for the exact authenticated owner/recipient pair, and a successfully loaded oldest-history boundary. Partial pages, loading/errors, blocked users, services and AI-test conversations do not show it.
- The Supabase match read is bounded to one row for the exact pair. It is not based on the inbox's latest twelve matches. Account and foreground checks reject late results; a failed or malformed response does not confirm a match. The read uses existing tables and permissions, with no backend/schema change.
- Local/demo and alternative-API conversations do not have a confirmed-match read contract, so they no longer display an invented match introduction. This does not disable their conversations or sending.
- The introduction uses a compact 40-pixel portrait and wrapping text. Explicit layout direction puts the portrait at the reading start in English and Sorani without double mirroring.
- Older-page failures now appear in a dismissible notice inside the visible history viewport, outside the scrolling/inverted list content. Retry and dismiss have 48-pixel touch targets. The notice does not resize the message list; loaded rows and reading position remain intact. Dismissal affects only the current error, and a new failure shows a new notice.
- The header no longer claims "Last seen recently" without a known last-seen time. It retains supported online status and the one-way AI-test disclosure.
- The translation inventory now audits `direction: ltr/rtl/inherit` as a technical layout enum, not text requiring translation. The dismiss action reuses the existing Sorani-translated label.

## Verification

- 50/50 new actual-source checks: `scripts/chat-presentation-check.cjs`. Includes exact/reversed pairs, invalid identities, foreign/malformed rows, absent matches, read errors, account/foreground changes, incomplete history, blocked/service/AI exclusions, notice dismissal and truthful header status.
- Final selected scan: 14/14 stages pass; 190 stages were not run in this continuation. Evidence: `tmp/master-scan/2026-09-26T20-25-06-052Z-9cb98e58/results.json`. Includes type/lint, runtime, source inventory/Sorani coverage, account boundaries, pagination, refresh budgeting, send foreground guards and draft/outbox recovery. Earlier runs exposed a missing dismiss label and a technical `ltr` classification; both were corrected before the final run.
- Four final presentation runs pass: English/WebKit 390x844 light; Sorani/Chromium 360x800 light; Sorani/WebKit 430x932 dark; English/Chromium 320x568 dark. Each checks 451-message pagination, failed-page dismissal/retry, complete and empty matched conversations, unmatched conversations, failed match reads and wrong-pair responses. RTL action/portrait positions are measured, not inferred from text translation. Evidence: `tmp/chat-presentation-mobile-2026-09-26/results.json`.
- Two ordinary-history runs use the same fixture data and viewport sizes as the before captures: `tmp/chat-presentation-after-2026-09-26/results.json`. The six final history runs each measured a 4-pixel anchor movement on successful older-page retry, within the existing 12-pixel threshold, with no horizontal page overflow or browser runtime errors.
- Two final AI-send regressions pass: `tmp/chat-presentation-ai-regression-2026-09-26/results.json`. The actual local SQL fixture retains one message after a lost response and reload, preserves newer text, and keeps the pending attempt when server support is unavailable. No external request is forwarded by these browser fixtures.
- All final browser runs use `tmp/chat-presentation-export`. Normal exports pass for web (`6f98615b7b27b70af9b6ee155b1fad87`), iOS (`a7b6fc69c307cb2d987531ee51117898`) and Android (`cf02005df87b282d842912661966786d`). These are JavaScript/Hermes exports, not signed native builds. The existing Sentry organization/project warning remains open.
- The owned local Expo preview was restarted on port 8098. Browser verification confirmed welcome-page content, navigation to sign-in and no recorded page errors. Screenshot: `tmp/chat-presentation-preview.png`. No login form was submitted.

## Visual Evidence

Same Sorani fixture, 360x844, failed older-page load:

- [Before: clipped error and unconfirmed match](../tmp/chat-presentation-before-2026-09-25/chromium-ckb-360-retry.png)
- [After: visible retry notice and preserved messages](../tmp/chat-presentation-after-2026-09-26/chromium-ckb-360-retry.png)

Additional final images inspected:

- [Confirmed match, Sorani dark](../tmp/chat-presentation-mobile-2026-09-26/webkit-ckb-430-midnight-empty-matched.png)
- [History failure, narrow English dark](../tmp/chat-presentation-mobile-2026-09-26/chromium-en-320-midnight-retry.png)

## Remaining Boundaries

1. Match status is a checked snapshot, refreshed every 30 seconds while eligible; it is not a real-time notification or a message-authorization mechanism. Sending and history authorization remain separate existing controls. Validate the new read with actual staging credentials/RLS before release.
2. Physical iPhone/Android keyboard, safe-area, screen-reader focus, native inverted-list anchoring, enlarged system fonts and language-switch behavior remain unverified. Browser dimensions and successful native exports do not replace these tests.
3. Compact AI-header/disclosure treatment and the rest of the app/admin visual review remain separate tasks. Human Sorani proofreading is still required; catalog coverage is not linguistic approval.
4. Older uncertain queues, project isolation, retention/deletion, notification delivery and the previously prepared AI/API server activation gates are not resolved by this UI continuation. The AI SQL migrations remain unapplied.

No backend changes, remote data mutation, migration activation, commit, push or publication were performed. The overall release plan is not complete.

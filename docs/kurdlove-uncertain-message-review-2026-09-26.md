# Review Of Older Uncertain Messages

Date: 26 September 2026. Local frontend/storage review only. No backend changes, deployment, migration, real-user mutation, commit or push.

Later continuation: [explicit local stopping of older attempts](kurdlove-uncertain-message-stop-2026-09-26.md) adds a confirmed stop action while preserving originals and unknown delivery status. The read-only description below is historical. Delivery reconciliation, projectless queues and the new runtime Sorani date-format finding remain open.

## Implemented

- API-backed chats with a project-bound, unconfirmed attempt from before the idempotent send contract now offer **Review saved messages**. The dialog shows saved text/time and attachment/shared-content indicators, explicitly labelled **Delivery unknown**.
- This is read-only review and private export, not delivery reconciliation. It does not send, delete, promote an old attempt to the new contract, clear a draft or unlock sending. Message-text similarity and absence from loaded history are never treated as proof of delivery/non-delivery.
- Export requires a separate privacy confirmation. The JSON retains the exact original conversation queue, including current/confirmed entries in that queue, and identifies its server, owner and recipient. It is not importable. Attachment references are included, but files are not fetched or embedded.
- Reviews are bound to an in-memory identity and exact stored bytes. A forged/cloned review, another account/recipient/server, a restart, changed storage, blocked recipient or stale foreground/screen lifetime cannot authorize the export. Reload creates a fresh review.
- Projectless v1/v2 records, corrupt queues, unsupported versions, duplicate attempt IDs and oversized data remain preserved and blocked. Their contents are not shown or assigned to the current server.
- The native share flow uses the existing private-export cache and its 24-hour grace/cleanup policy. User-saved copies outside the app are not removed by account deletion. Web download object URLs are revoked after handoff.
- English and Sorani copy, localized saved dates, RTL order, 48-point controls, reduced-motion support and a fixed header with a bounded scrolling body are included. The component is not mounted for normal Supabase chats.

## Verification

- 46 new actual-source/storage/export/callback checks pass. They cover exact preservation, forged/stale reviews, account/project isolation, unbound legacy records, bounded reads, export names and native-cache expiry. These use isolated storage and share fixtures, not physical devices.
- The final selected master scan passes 13/13 stages; 192 other stages were not run. Evidence: `tmp/master-scan/2026-09-26T21-21-53-737Z-f8dadfbb/results.json`. It includes source/runtime policy checks, language/font coverage, project outbox and recovery regressions, export/cache checks, foreground/draft recovery, TypeScript and lint.
- Four final API mobile-browser scenarios pass: English/WebKit 390x844 light, Sorani/Chromium 360x800 light, Sorani/WebKit 430x932 dark, and English/Chromium 320x568 dark. The last case includes multiple entries and a long unbroken text segment. All network requests are intercepted; no real messages are sent.
- Browser checks exercise a lost response and same-ID retry (one stored message/notification), pre-upgrade blocking, explicit export/cancel, exact exported bytes, stale-review refusal, reload/restart, preserved newer typing, untouched queues, RTL order, touch targets and header/scroll separation. No private attachment is fetched and no browser page errors occur.
- Evidence: `tmp/uncertain-message-review-mobile-verified-2026-09-26/results.json`. API fixture bundle: `tmp/uncertain-message-review-api-web`, web entry `f340e26dbcc9c7c1f0e2a752ed17efbb`.
- Two ordinary Supabase history mobile-browser regressions pass with final normal source: English/WebKit and Sorani/Chromium. Loaded history, failure/retry and older-page anchoring are preserved (4px anchor movement). Evidence: `tmp/uncertain-message-review-supabase-regression-2026-09-26/results.json`.
- Normal web/iOS/Android JavaScript/Hermes exports pass in `tmp/uncertain-message-review-normal-export`: web `7f374e421cba095d3fd334346e57561b`, iOS `fd9d25c87ec6060d05944d4231811356`, Android `76e40a8a567d5a7176ef3e86022341dd`. These are not signed native builds. The existing missing Sentry organization/project warning remains.
- The local preview was restarted with normal configuration at `http://127.0.0.1:8098/welcome`. Welcome content and sign-in navigation were verified without browser page errors. `git diff --check` passes. The preview is local to this PC, not an externally reachable mobile link.
- Language/font checks pass with no missing active-source translations. This is catalog coverage, not a native linguistic/accessibility sign-off.
- Earlier failed/intermediate checks are retained: a cached Supabase transform initially invalidated the API fixture; filename/locale classification issues were corrected; one generated language-report write failed and passed on retry. Visual inspection found a compressed modal header and an in-progress fade; both were corrected and the final four browser scenarios rerun.

## Screenshots

- [Sorani review, 360px](../tmp/uncertain-message-review-mobile-verified-2026-09-26/chromium-ckb-360-kurdlove-review.png)
- [Private export confirmation, 320px dark](../tmp/uncertain-message-review-mobile-verified-2026-09-26/chromium-en-320-midnight-export-consent.png)
- [Changed-data refusal](../tmp/uncertain-message-review-mobile-verified-2026-09-26/webkit-en-390-kurdlove-stale-review.png)

## Still Open

1. Delivery reconciliation or an explicitly consented retirement contract for older uncertain attempts. The old API may have ignored the attempt ID, so a new client cannot prove that replay is safe. A private export alone is not sufficient evidence.
2. Verified ownership/recovery for projectless queues. Matching account/recipient IDs do not establish server ownership.
3. Durable queue/draft deletion, retention, project isolation for drafts/copies and coordination across simultaneous app runtimes. This change does not add encryption to the existing AsyncStorage outbox.
4. Real API/Prisma/PostgreSQL acceptance, prepared AI migration activation, durable notifications, media contracts and full-history scaling.
5. Physical iOS/Android share-sheet, focus/screen-reader, keyboard, process-death and lifecycle acceptance. Local JavaScript/Hermes exports are not signed binaries or native acceptance.
6. The wider app/admin launch checklist remains open. This is not a whole-repository security approval.

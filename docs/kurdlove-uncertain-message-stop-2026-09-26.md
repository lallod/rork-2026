# Stopping Older Uncertain Message Attempts

Date: 26-27 September 2026. Local app/storage changes only. No backend change, real-user mutation, migration, deployment, commit or push.

## Completed Locally

- Project-bound older API attempts can be stopped after a separate, explicit confirmation in **Review saved messages**. Cancel does not write anything. Private export remains available before and after stopping.
- Stopping is not deletion, recall or delivery confirmation. Original validated entries, draft bindings, metadata and unrelated entries remain stored. Stopped IDs live in the same conversation envelope; there is no destructive copy/move sequence.
- Stopped entries retain **Delivery unknown** and gain **Attempt stopped on this device**. They are excluded from retries after reopening/restart, without upgrading their send contract or marking them delivered.
- The draft stays unchanged. Different new content can be sent. The original draft generation and equivalent API content cannot silently acquire a replacement attempt ID. Comparison covers whitespace, default text type, empty optional fields, generated attachment/share text and API-ignored metadata. Original fingerprints/content are not rewritten.
- Normal prepare/confirm/clear operations retain stopped entries and unknown envelope fields. Stopped entries cannot be confirmed/cleared through the pending-message API. Imported active duplicates fail closed.
- The queue accepts at most 50 stopped plus 50 active entries and 2.5 million serialized characters. Stopped entries do not consume active-message slots. Oversize/corrupt/unsupported data is rejected without deletion.
- Review identity, exact saved bytes, project, owner, recipient and current screen/account are revalidated. Same-runtime mutations serialize. Lost write replies require exact readback; uncertain failures ask the user to reload instead of claiming nothing changed.
- Stopping makes no network send, draft retirement or media fetch. Compatible older clients with the pre-contract guard still block these records. Downgrades to clients predating that guard are not supported or verified.
- English/Sorani copy, RTL, reduced motion, 48-point controls and small-screen scrolling are included. This UI is not mounted in ordinary Supabase chats.

## Verification

- **98 actual-source checks pass**, including 52 new cases. They cover consent/cancellation, stale/forged reviews, account changes, write/readback failures, restart, capacity, preservation during later sends, equivalent content and actual component callbacks. Storage/share fixtures are not physical devices.
- **20/20 selected stages pass** on final app source; 185 stages were not run. Evidence: `tmp/master-scan/2026-09-26T21-51-13-308Z-21d8b18c/results.json`. Includes API send, outbox/project isolation, foreground, acknowledgements, draft/finalization/story recovery, export/cache/deletion regressions, language/font checks, TypeScript and lint.
- **Four final API browser scenarios pass**: WebKit English 390x844 light, Chromium Sorani 360x800 light, WebKit Sorani 430x932 dark, Chromium English 320x568 dark. Evidence: `tmp/uncertain-message-stop-verified-mobile-2026-09-26/results.json`.
- Each exercises lost-response same-ID recovery, export/cancel, stale export/stop refusal, stop/cancel, original-entry/draft preservation, post-stop export, identical-content refusal, a different new send and restart. Two messages/notifications are stored: one recovered message plus one deliberate new message. No external request is forwarded, no private attachment is fetched, and page-error assertions remain enabled.
- **Two ordinary Supabase browser regressions pass** on final normal source. History, retry and older-page anchoring are preserved (4px movement). Evidence: `tmp/uncertain-message-stop-supabase-regression-2026-09-26/results.json`.
- Final API fixture: `tmp/uncertain-message-stop-api-final-web`, entry `c9fc03eca86cb4350e2f7fef65a67821`.
- Final normal JavaScript/Hermes exports: `tmp/uncertain-message-stop-final-normal-export`; web `17a1f8b40986e68d96b0bf3b68e9132d`, iOS `2b71f8574968078776db6b6db1ba1fb1`, Android `ca7cf99e44561a68129851cdbc7767d3`. These are not signed builds or physical acceptance. The missing Sentry organization/project warning remains.
- Language inventory: 3,208 active user-visible sources, zero missing catalog translations. This is not runtime locale support or linguistic sign-off; see the new finding below.
- An intermediate WebKit run reported a cross-origin error for the simulated conversation endpoint. Explicit origin/preflight headers were added to the fixture, then all four scenarios passed without suppressing page errors. Failed evidence remains in `tmp/uncertain-message-stop-final-mobile-2026-09-26`. The changed script passes a syntax check.
- Preview restarted at `http://127.0.0.1:8098/welcome`. Initial navigation timed out during Metro compilation; the subsequently loaded welcome page and sign-in navigation passed without page errors. This is PC-local, not a mobile tunnel. Screenshot: `tmp/uncertain-message-stop-preview.png`.
- `git diff --check` passes; unrelated working-tree changes were preserved.

## Screenshots

- [English stop confirmation, 390px](../tmp/uncertain-message-stop-verified-mobile-2026-09-26/webkit-en-390-kurdlove-stop-consent.png)
- [Sorani stopped attempt, 360px](../tmp/uncertain-message-stop-verified-mobile-2026-09-26/chromium-ckb-360-kurdlove-stopped.png)
- [Long-content confirmation, dark 320px](../tmp/uncertain-message-stop-verified-mobile-2026-09-26/chromium-en-320-midnight-stop-consent.png)

## New Language Finding

The Sorani Chromium screenshot shows a Norwegian month abbreviation. A separate isolated probe with host locale `nb-NO` confirms this Chromium build lacks `ckb-IQ` in `Intl.DateTimeFormat`: supported locales are empty, resolved locale is `nb-NO`, and the date is `26. sep. 2026`. WebKit supports `ckb-IQ` and produces Sorani instead. The shared date/time formatter relies on native locale support. A deterministic Sorani fallback, timezone/calendar validation and runtime-specific tests remain an open fix. This is not missing static text and is not marked passed.

## Remaining Gates

1. Verified delivery reconciliation, never inferred from text/history. Stopping locally does not prove whether the recipient received the original.
2. Ownership/recovery for projectless, corrupt and unsupported queues. Ambiguous active duplicates and canonical media/ID alias contracts remain fail-closed or separately open.
3. Project isolation for drafts/copies, account-deletion/outbox lifecycle, retention/cleanup and coordination across simultaneous runtimes. Stopped originals have no automatic expiry, remain in existing unencrypted AsyncStorage and conservatively block equivalent content until future verified resolution. No resend/restore override is added.
4. Real API/Prisma/PostgreSQL and concurrent-worker acceptance, prepared AI migration activation, durable notifications and history scaling. No remote service changed.
5. Physical iOS/Android storage interruptions, sharing, keyboard, focus, screen readers and process death. Browser emulation and JavaScript exports are not native acceptance.
6. Runtime Sorani date/time fallback, then remaining app/admin/integration work. This is not whole-app completion or a new whole-repository security sign-off.

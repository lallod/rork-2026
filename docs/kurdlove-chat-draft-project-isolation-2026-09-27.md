# Chat draft project isolation

Date: 27 September 2026. Local implementation; not release or physical-device acceptance.

## Finding and fix

Chat drafts previously used only mode, account, recipient and composer context as their address. Equal account IDs in different backend environments could therefore share draft text, recovery copies and account-deletion markers.

New addresses also carry the configured backend identity. Supabase uses its canonical origin; the alternative API uses a provider-prefixed origin and base path. The identity is captured once per runtime. Invalid configuration cannot authorize storage access. Chat and story reply producers now use the same address builder.

- Reads, writes, repair, recovery-copy preview/disposal, export and finalization require the current project.
- Account-deletion markers include project and account. Cleanup retries do not read or erase another project's payloads or markers.
- Existing record prefixes and payload formats are retained; four-part legacy and five-part scoped addresses are distinct keys. No mass migration or storage reset occurs.
- New live outbox entries require a same-project draft binding. Existing project-scoped queues may still contain legacy bindings, but a legacy binding cannot finalize a draft. Its acknowledged send receipt is retained as possible future ownership evidence, without another send. The chat shows the existing translated read-error notice.
- Projectless old draft/copy payloads are not opened, exported, sent, overwritten or deleted. The saved-draft library shows an English/Sorani notice based on address metadata only. It does not misleadingly say there are no drafts.
- Cleanup does not report complete account erasure while matching projectless drafts still require reconciliation. Known scoped records are erased, but the durable deletion intent and unresolved status remain.

## Verification

The new source suite exercises actual project, draft, outbox and chat retry code with isolated storage: 37 checks, including two backend projects with identical IDs, separate runtimes, API paths, provider/protocol/port boundaries, invalid configuration, foreign recovery/export candidates, old markers, partial deletion, a write completing after retirement, and retention of legacy acknowledgement evidence.

Existing regression fixtures now use explicitly project-bound addresses. Their recovery, conflict, exact-data export, account-switch and acknowledgement assertions remain in place. Legacy handling has separate adversarial cases rather than being silently upgraded by the test loader.

Final-source verification completed locally:

- 26/26 selected scan stages pass, including TypeScript, lint, language coverage and the adjacent recovery/account-isolation checks. The source suites report 808 checks, including the 37 new cases. The other 181 registered stages were not run in this selected scan. Evidence: `tmp/master-scan/2026-09-26T23-01-33-771Z-eafdecbb/results.json` and `summary.md`.
- 12/12 mobile-browser scenarios pass: four project-isolation scenarios with the normal Supabase configuration, four with the alternative API configuration, and four API uncertain-send regressions. Evidence: `tmp/draft-project-verified-mobile-2026-09-27/results.json`, `tmp/draft-project-verified-api-mobile-2026-09-27/results.json`, and `tmp/draft-project-verified-send-2026-09-27/results.json`.
- Browser coverage includes WebKit and Chromium at 320, 360, 390 and 430 CSS-pixel widths, English/Sorani and light/midnight themes. The project scenarios verify restored current-project text, concealed foreign/legacy payloads, unchanged original bytes, retained legacy receipts without resending, translated warnings and zero forwarded remote requests. Screenshots were inspected for clipping and overlap.
- Final local JavaScript exports pass for web, iOS and Android in `tmp/draft-project-verified-export-2026-09-27`. Bundle identifiers: web `278ce313115e3a8103595da4e440cec2`, iOS Hermes `3d5d53c0060766ae8b8c9dc1468d5054`, Android Hermes `f12aaefe56f39c033021557002ef3488`.
- The alternative API web export passes in `tmp/draft-project-verified-api-2026-09-27`, with entry identifier `0e279cd5d37b6b574e85325ab740c1b1`.
- After the final browser-fixture adjustment, script integrity passes for 350 scripts across 10 packages. The local welcome/sign-in preview loads without reported browser runtime errors. Existing missing Sentry organization/project configuration and React Native shadow deprecation warnings remain.

These are isolated fixtures, browser checks and diagnostic JavaScript/Hermes exports, not signed native builds, real-provider acceptance or physical iPhone/Android tests. No fixture messages or notifications were delivered to real users.

## Remaining boundaries

1. Ownership-based reconciliation of projectless drafts, copies, markers and receipts remains open. Equal user IDs alone are insufficient. There is deliberately no user-facing reassignment, raw legacy export or bulk-delete shortcut yet.
2. Retention and confirmed-account-deletion handling for live outboxes and local/demo message/send journals need their own review. This change isolates draft data; it does not claim to isolate every message store.
3. AsyncStorage does not provide atomic cross-runtime compare-and-swap. Existing same-runtime queues and conflict checks are not a distributed lock.
4. Device backup/reinstall, encryption/retention policy, total storage failure, native process death and real iOS/Android storage behavior remain acceptance work. Draft storage has not been converted into an encrypted vault.
5. Real database/JWT/RLS and provider acceptance, prepared AI migrations, notification delivery, broader app/admin polish and the full release candidate audit remain open.

No real account was deleted. No backend migration, publication, commit or push was performed.

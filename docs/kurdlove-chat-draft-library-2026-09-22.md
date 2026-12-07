# Package 73: account-wide saved chat drafts

Date: 2026-09-22. Part 1 remains open. No backend changes, real account mutations, commit/push or publication.

## Delivered

- A compact saved-drafts control beside Messages search opens a scrollable account-wide inventory. It includes readable drafts, unreadable active records and copy-only routes, with one entry per canonical scope.
- Discovery reads payloads only for the exact current account and local/live mode. Deletion markers are checked before and after inventory reads. Unknown/noncanonical owner addresses are not guessed.
- Opening an entry verifies its original supported route, stored recipient, exact source bytes and current account. The latest blocked/hidden-recipient policy is checked both before and after validation. Changed or missing data stop navigation and offer reload.
- The inventory is cleared when reloading, closing or encountering a validation error. Account/focus/preference-state transitions invalidate the component and late results. No message is sent and no draft is written by inventory/navigation.
- Unsupported or blocked destinations have generic disabled rows, without recipient names or draft previews. Raw corrupt data never appear in the list. This does not reconstruct or delete unreadable data.
- Modal controls have 44-pixel targets, safe-area padding, bounded width/height and independently scrolling entries. Five new labels have manual Sorani translations; authored names and text are not translated.
- The new actual-source check is registered in package scripts and the local master scan. Translation-audit exceptions for the internal `kind`/`copies` discriminants are constrained to this component and their two variable contexts, not global word exclusions.

## Verification

- 32/32 new actual-source tests pass. Coverage includes cross-account/mode exclusions, read-only inventory, unknown contexts, copy deduplication, changed/deleted records, forged addresses, deletion markers, storage failure/retry, recipient binding and account/policy changes during navigation.
- 679 existing focused chat/export checks also pass: 711 total. These use isolated storage/session fixtures and mocked native APIs, not live data or physical devices.
- TypeScript and targeted ESLint pass. Implementation integrity, production environment, master-scan runner regressions, package-script integrity (334 scripts across 10 packages) and whitespace checks pass.
- 24 selected browser runs pass: three new flows at 390x844 English, fourteen new/existing route/copy flows at 360x800 English, and seven new/existing recovery flows at 360x800 Sorani. Other harness scenarios were skipped; no full browser/master scan is claimed.
- Six additional successful reruns of the new flows at 360x800 English/Sorani produced stable screenshots with CSS animations completed for capture. Initial screenshots caught the modal fade mid-animation; this was not treated as visual acceptance.
- Screenshots visually inspected: `rork-2026-main/expo/.tmp/chat-draft-library/en-360x800/inventory.png` and `ckb-360x800/inventory.png`. Assertions also check dialog bounds, hidden foreign/raw content, preserved current drafts/messages, stale-source rejection and retry after read failure.
- Fixture entry: `entry-ca93864e717ed5b0016c991cec0e59ea.js`. This test-access-enabled bundle must not be published.
- Translation coverage: 728 files, 58,740 occurrences, 3,171 active user-visible sources, 409 dynamic patterns, 2,593 manual sources and zero missing in the registered inventory. Dynamic runtime coverage, active review and 12 font-contract checks pass. These automated results do not replace human Sorani proofreading.
- Clean diagnostic JavaScript exports pass for web, iOS and Android with authentication required and demo/E2E access disabled. Each entry contains `listAccountChatDrafts` and `chatDraftNavigation` and excludes `kurdlove_access_state`. Output: `tmp/chat-draft-library-final`. These are not signed installation builds or physical-device acceptance.
- Final entries: web `entry-0736de04be8852842e09133b1ac2c687.js`; iOS `entry-9ed57fa85d68c8dd3cbd356f66cc9ffd.js`; Android `entry-daecd0b8772c3045eaffc12b1e07d244.js`.

## Remaining boundaries

1. Unknown route contexts, provider-only routes without verifiable recipients, malformed/noncanonical addresses and corrupt copy formats remain preserved but not reconstructed. Deliberate raw export/disposal requires a separate reviewed workflow.
2. The account library does not replace chat-screen repair or resolve attachment-only contexts, unavailable shared content and older ambiguous send completions. Readable copies still use the existing explicit review/export/delete flow.
3. Local storage remains scoped by account/mode, not backend-project identity. Cross-runtime atomicity and authoritative media ownership remain open.
4. Live-backend/staging acceptance, native process death, actual iOS/Android interaction, assistive technology and native modal/keyboard behavior remain unverified. The existing Sentry organization/project build warning remains open.
5. Broader app/admin release work remains tracked in the three-part plan. This package is not a full-app completion claim.

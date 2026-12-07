# Ordinary Supabase Chat History, 25 September 2026

## Delivered Scope

- Ordinary Supabase conversations can load older messages in pages of 200. The existing membership lookup now advances through batches of 80 instead of silently stopping there.
- Boundaries use `(created_at, id)` consistently, preserving PostgreSQL microseconds and resolving equal timestamps deterministically. Cursor input, page boundaries, participants, account and foreground are validated before private-media resolution.
- The list opens at the newest messages. Loading older pages retains the reading position through an inverted virtualized list, without estimating content-height differences.
- Older-page failure retains loaded messages and offers deliberate retry; duplicate loading is guarded synchronously. Initial/refresh failures retain the existing fail-closed presentation.
- Date separators use actual calendar dates, not an unconditional Today label. Numeric dates avoid untranslated month-name fallback when the browser lacks a Sorani Intl locale. Older local records with no date are not assigned an invented date.
- Confirmed chat/story sends and confirmed read receipts update the account-owned paged cache. Read requests advance in batches of at most 200 IDs.
- Reporting an older ordinary Supabase message retrieves that exact message after validating the conversation participants. The report query has a separate account/conversation/message cache key.
- New loading and failure text has Sorani translations. The language inventory now distinguishes scoped date-formatter options from visible text, with a regression assertion.

No migrations, production reads/writes, backend changes, deployment, publication, commit or push were performed for this continuation. Earlier uncommitted work was preserved.

## Evidence

- `node scripts/message-pagination-check.cjs`: 37/37 cases. Includes 451 equal-time messages in 200/200/51 pages, exact-size termination, microseconds, invalid cursors, wrong participants, crossed boundaries, stale account/foreground, conversation 161, non-advancing memberships, report targets, real QueryClient updates, 200-ID receipt batches and duplicate load attempts.
- Selected regression run `tmp/master-scan/2026-09-25T09-34-53-762Z-11e57f87/results.json`: 18 PASS and one language-inventory ERROR. The error was caused by technical date-format enum strings, not a missing user-facing translation.
- Final-source rerun `tmp/master-scan/2026-09-25T09-41-11-717Z-e0b4a06e/results.json`: language coverage, pagination tests, and Expo TypeScript/lint all PASS. The language check includes the new exclusion regression. This is not a fresh full-repository scan or a claim that every release gate passes.
- `node scripts/message-pagination-visual-check.cjs`: final normal web bundle passes isolated WebKit/English at 390x844 and Chromium/Sorani at 360x844. Both cover newest-message entry, an older-page error, retained rows, retry, intermediate and oldest pages, timestamp+ID request order, no page exceptions and no document-width overflow. Measured anchor movement after retry is 4px in each browser (test limit: below 12px).
- The browser test intercepts every remote request. Fabricated authentication and fixture messages never reach Supabase. This validates client behavior, not real server RLS or network reliability.
- Screenshots and request manifests: `tmp/message-pagination-2026-09-25/`. Five screenshots per browser cover latest, initial older boundary, retry, older page and oldest page. Temporary earlier failure images are diagnostic evidence, not final acceptance captures.
- Final diagnostic JavaScript exports for iOS, Android and web pass at `tmp/message-pagination-native-export`. Normal Supabase-authenticated web output is restored at `rork-2026-main/expo/dist`; no demo/E2E bypass is enabled. These are not signed applications or store acceptance.
- Existing missing Sentry organization/project configuration remains a build warning and is not resolved by this change.
- Local Expo preview at `http://127.0.0.1:8098/welcome` passes an isolated Chromium smoke check at 390x844: the observed Login control navigates to `/auth?mode=login`, email/password fields render, and no page exceptions occur. No credentials are submitted and all external requests are blocked. Earlier smoke attempts expected the wrong visible label/route; these were harness failures, not evidence of a broken app. Captures: `dev-preview-diagnostic.png` and `dev-preview-login.png` in the screenshot directory above.

## What Is Still Open

1. AI chat needs a server-supported timestamp+ID history contract. Its current RPC returns the oldest limited window. The UI does not advertise unsupported pagination.
2. The alternative API needs its own pagination and exact report-target contract. No unsupported cursor is sent there.
3. Very long conversations need a separate refresh/network-budget review: TanStack infinite-query refresh revalidates all loaded pages sequentially. Loaded history is not a constant-cost realtime subscription.
4. Actual concurrent new/deleted messages, real Supabase policies, private-media access and account separation need staging tests with isolated accounts.
5. Native keyboard, inverted-list accessibility order, screen readers, large system text, mixed-media row heights and physical iPhone/Android scrolling remain unverified. Browser emulation cannot close these checks.
6. The broader maintained plan remains open: server idempotency, ambiguous older outboxes, project isolation/retention, recovery of damaged storage and remaining app/admin acceptance.

## Reproduction

Build the normal web app first, with Supabase authentication enabled and demo/E2E access disabled. Run the pagination source check and the isolated visual check above. The visual harness serves `dist` on an ephemeral loopback port, blocks external traffic and closes its browser/server afterward. Review the final `results.json` and named screenshots, not old failure captures.

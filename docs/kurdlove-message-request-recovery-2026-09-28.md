# A03: reopen an accepted request after conversation failure

Date: 2026-09-28. Scope: the remaining client recovery case in the single locked
[PLAN.md](../PLAN.md). This report is evidence, not a new work queue.

## Reproduced defect

The existing exact-row action correctly saved `accepted` and could retry a failed
conversation RPC without rewriting the status. However, a newly loaded request
reader fetched only `pending` rows. The fresh-reader test returned zero requests
after acceptance succeeded and conversation creation failed. This reproduces
item 3 in the historical [action report](kurdlove-message-request-action-2026-09-25.md).

## Delivered

- Read accepted requests as well as the existing pending page, using captured
  account credentials. Accepted rows survive reload without a new device-local journal.
- Suppress an accepted row only when a live, exactly-two-member conversation for
  the same account/peer is positively confirmed. Membership filtering is separate
  from the full member list; group, deleted, unrelated or incomplete membership
  evidence cannot stand in for a completed pair.
- Read accepted-request and conversation pages to exhaustion with increasing ID
  cursors. A completed first page cannot hide a later incomplete request. Even
  server pages shorter than the requested size are continued until empty.
- Validate identity, status, payload shape and cursor progress. Read failures are
  errors, not a successful empty list. Profile visibility/signing protections are
  retained and hydration uses bounded groups.
- Reconcile pending/accepted read snapshots so a request is not displayed twice
  or left pending after a confirmed completed acceptance.
- Show the existing `Finish accepting` action with an English/Sorani explanation.
  Decline is disabled for a saved acceptance. Only an explicit tap calls the
  existing exact-row action and idempotent conversation RPC; list reads never write.
- Refresh both requests and conversations after an uncertain action. A lost RPC
  response may mean the conversation already exists. Navigation still requires
  confirmed success, and stale account/screen completions remain ignored.

No schema, migration, RPC, access policy or admin behavior was changed. The two
server operations remain separate; this is recovery, not a new atomic transaction.
The alternative API-only backend is unchanged and outside the active Supabase scope.

## Verification

| Check | Result |
| --- | --- |
| New actual-source recovery suite | 51/51 PASS; [recorded results](verification/message-request-recovery-2026-09-28.json) |
| Existing exact request actions and UI callbacks | 169/169 PASS |
| Existing inbox/account reads | 138/138 PASS |
| Existing message foreground guard | 58/58 PASS |
| Existing local request storage/decisions | 70/70 PASS |
| Real request screen with fixture providers | 24/24 browser combinations PASS; [matrix](verification/message-request-recovery-ui-2026-09-28.json) |
| TypeScript and lint (`pnpm rork:check`) | PASS; zero errors, two previously recorded B06 cleanup-ref warnings |
| Sorani coverage, dynamic strings, review and fonts | PASS; 3,313 active user-visible sources, zero classified missing |
| Supabase live surface source guard | PASS; 78 functions |

The new suite exercises repeated failure/reopening, uncertain successful RPCs,
separate client instances, already-resolved and opposite decisions, page bounds,
short pages, invalid responses, changed accounts and recovery-only reads. Its
server is a shared in-memory fixture. It does not prove real database locking,
RLS enforcement, two-device consistency or PostgREST execution.

The visual fixture bundles the actual request screen, localized controls, fonts,
icons and styles. Surrounding providers/navigation and transport are mocked;
all external network requests are blocked. It checks Chromium and WebKit at
320/360/390 px, English/Sorani, light/dark, recovery/read-error/busy states,
44 px minimum controls, disabled decline, no clipping/overlap, retry and confirmed
navigation. There were no page errors or network requests. It is not physical
iPhone/Android or native screen-reader acceptance.

These two 320 px captures were visually inspected:

![English recovery](verification/message-request-recovery-en-320-2026-09-28.png)
![Sorani recovery](verification/message-request-recovery-ckb-320-2026-09-28.png)

The first browser launch needed permitted subprocess access after sandbox EPERM.
Test-only font loading and omitted-false ARIA handling were corrected; no app
protection was relaxed. One isolated-test array assertion was normalized across
VM realms. Final test counts above are after these harness corrections.

The package-script inventory check remains blocked by the already recorded
`tmp/font-diagnostics/bin` EPERM under C04. The actual changed command's two test
scripts ran successfully. This report does not mark that broader inventory passed.

## Retained work and remaining boundary

Previously delivered attempt IDs, precise acknowledgements, safe handling of
unknown old data and local request journals are retained from the
[consolidated evidence](verification/consolidation-2026-09-27.md). Existing
[cooperating-tab coordination](kurdlove-local-message-coordination-2026-09-27.md)
is not reopened or upgraded to a claim of native multiprocess safety.

The documented local acceptance/reopening gap is closed. A03 stays DELLEVERT
because real deployed conversation identity, access policies, opposite concurrent
decisions and server locking still need the A06 proof. Native process interruption
remains T19. The next code remainder is A04, not another messaging or whole-app scan.

## Source identity

Dirty working tree based on `69f658380854e2dad909d1345e044c22c5ed9fb8`.
SHA-256 hashes; app paths are under `rork-2026-main/expo`:

| File | SHA-256 |
| --- | --- |
| `lib/api/social.ts` | `c37c32ea9e76353332759407edb0b17e5d0904d2144805fc34652b6778a0ba0e` |
| `app/message-requests.tsx` | `503d5b888fa868db565e44a0fbf80453aa6f874eba8fafc82c2e3a5ce3063bf7` |
| `lib/i18n/soraniManual.ts` | `3cab772d79602af01ee2e2860a1bc2ec9a563b2afc6547cb39ee7b7a15ab44f4` |
| `scripts/message-request-recovery-check.cjs` | `d6be699124930b5f3246c892b97441b175f1d9b14b444a56450eaeb681d00286` |
| `scripts/message-request-recovery-visual-check.cjs` | `2354586c549d4c64d60341dc978ac1ce1616d36397fa246734e17d3ad939b17b` |

Primary query reference: [Supabase nested relationships](https://supabase.com/docs/guides/database/joins-and-nesting).
The repository's membership policies and `create_dating_conversation` contract
were read, not redeployed. No real account operations, new native build, publication,
commit/push, backend changes or fresh full audit occurred.

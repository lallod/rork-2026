# Package 34: account-bound event removal

Date: 2026-09-20. Local client changes; not a whole-app completion claim.

## Corrected boundaries

The previous Supabase delete function resolved the account after the action had
started and accepted any truthy returned ID. The detail screen deleted without
a confirmation dialog; both screens could process stale callbacks, and cache
errors could be reported as write failures.

- `deleteLiveEvent` now requires the initiating owner. Its Supabase helper uses
  the existing captured-account/fixed-client mechanism throughout the operation.
- An owned-row preflight validates exact event ID, organizer and deletion state.
  The update remains a soft deletion with ID, organizer and not-yet-deleted
  filters. Its acknowledgement requires that same identity and a valid timestamp.
- Lost, malformed or rejected write responses trigger one owner-bound read, not
  an automatic second write. Only a visible, exactly matching soft-deleted row
  confirms success. Missing/denied rows are not treated as proof of deletion.
  Explicit retries can recognize an already-soft-deleted owned row.
- Both screens share `useEventRemoval`. Confirmation callbacks are bound to
  account, screen scope and current prompt. Stale dialogs, returning accounts,
  unmounts and duplicate confirmations cannot start the old operation again.
- Pending buttons expose disabled/busy state; My events includes a spinner.
  Confirmed removals prune the current account's flat, paged, own and detail
  caches. Cache/refetch failure cannot become a false deletion failure. A local
  confirmed-removal marker prevents a duplicate write within that controller.
- Local draft removal also uses the guarded UI and confirmation flow, but its
  underlying storage contract is not repaired by this package (see next work).
- The new internal error has a Sorani translation. No theme or layout overhaul.

## Verification

- `node scripts/event-removal-check.cjs`: **66/66 PASS** on final source.
  Uses actual source, actual account-scope machinery for transport, a bounded
  in-memory query model and actual TanStack QueryClient for hook cache behavior.
  Covers wrong owners/targets, malformed acknowledgements, unknown outcomes,
  idempotent retry, departure/return, prompts, double confirmation, write/cache
  failures, account-only cache pruning and both actual screen callbacks.
- `node scripts/event-removal-visual-check.cjs`: **8/8 PASS** on final source.
  Actual MyEventCard, AppAlertHost, removal hook, RN Web, translations and fonts;
  fixture account/API only. English/Sorani, light/midnight, widths 320/390.
  Confirmation/cancel/retry, pending state, stale-dialog account change, successful
  removal, dialog control height and document overflow are checked. No external
  requests or page exceptions. This is component-level, not full authenticated
  page, native alert or live database acceptance.
- Evidence: `.tmp/event-removal/results.json` and 16 confirmation/pending images.
  Sorani 320px midnight confirmation and English 390px light pending inspected.
- Prior community event suite: **14/14 PASS**. Expected-owner calls and moved
  source guards were updated, not removed. Final full-scan evidence follows.
- Final normal Expo web export PASS: authentication required, demo/E2E access
  disabled. **71/71 signed-out routes PASS**, no route failures.
- Full local scan completed: **105 PASS and one ERROR** from the obsolete
  implementation-location guard, corrected and rerun below. All 106 selected
  local stages therefore have passing evidence across these runs, not a single
  uninterrupted green run. Full evidence: `tmp/master-scan/2026-09-20T11-24-30-100Z-db0658e3/results.json`,
  completed `2026-09-20T11:31:15.703Z`. 34 other stages were unrun.
  TypeScript/lint, source translation checks and local native-readiness passed.
  Its old implementation-location guard failed
  because confirmation moved into the shared hook. The corrected guard requires
  both screen connections plus the hook's confirmation call. It passed on rerun.
- Final-artifact and implementation rerun: **2/2 PASS**, with 138 other stages
  unrun by that explicit selection, not a second full scan. Evidence:
  `tmp/master-scan/2026-09-20T11-28-31-444Z-a67e0c42/results.json`, completed
  `2026-09-20T11:28:36.117Z`. The full scan's earlier artifact stage inspected the
  preliminary export; this separate rerun is the final artifact evidence.

Initial checks caught a relative/absolute path mismatch in the new browser test
harness and two catalog gaps: a new error phrase and an unnecessary explicit
spinner-size token. The harness path, translation and redundant prop were fixed,
then focused tests/browser checks rerun. A preliminary route build started before
those last text changes and is not final-source build evidence.

## Candidate identity

The candidate remains in the existing dirty worktree, not the older GitHub HEAD
`69f658380854e2dad909d1345e044c22c5ed9fb8`. SHA-256:

| File | SHA-256 |
| --- | --- |
| `expo/lib/api/eventRemoval.ts` | `829CD9D7C1BB1CB668D704C59C57A8929630C595259B41CFD2F958CB6E9E79AA` |
| `expo/lib/events/useEventRemoval.ts` | `AB75596E10530FBB27194BC3773E41ADFE7770E8CEE71AF368A5BC556CC8EBA0` |
| `expo/app/my-events.tsx` | `68843C48116A09CA2DF02E158AA7D82034AEF38475BA72E6876E27CECEA699C6` |
| `expo/app/event-detail.tsx` | `62D80237607EDFCC713A046D564341A4E2FE539D8CCE0361CA6042859E4FE110` |
| `scripts/event-removal-check.cjs` | `B8DEE171FF42FDF0046C4EF85371499FE540949E37DE7C892367FE69EA1129E5` |
| `scripts/event-removal-visual-check.cjs` | `0C438D2D088AE0EB12FF358C43700ED92744719294B35932251965D5DBC2FA5E` |
| `expo/dist/_expo/static/js/web/entry-dad975eb02e334aa9862a6f1c0df57ec.js` | `9341DEF7294A8074CF47B375FA190BF163BA69E0686239C6954E93D51CCB65E2` |

`expo/` is relative to `rork-2026-main/`. The entry is 8,202,047 bytes. Artifact
checks cover eight text files including two JS files, patterns and decoded
strings; zero configured known-secret values were available for comparison.
34 PNGs, one ICO and six fonts are excluded. Native binaries, Git history,
binary metadata, runtime injection, arbitrary obfuscation, network data flow and
credential validity are not proven. This is not a signed native build or OTA.

## Remaining boundaries

This is not a backend migration. Existing ownership/RLS/trigger behavior was
read in local SQL but not executed against staging. No real event was deleted.
The non-Supabase legacy HTTP delete remains a separate auth/response-contract
boundary. Locks and confirmed state are per mounted controller, not a durable
journal, cross-screen mutex or independent-tab transaction. Native alert queues
and real mobile lifecycle still require device acceptance.

Next confirmed finding: `localEvents.ts` turns malformed storage into an empty
list; removal subsequently saves that empty list. An actual-source isolated probe
seeded malformed JSON and observed it overwritten with `[]`, without device or
network access. The next package should validate and preserve invalid data,
serialize all local event writers, require exact ownership and reject ambiguous
removal, while reviewing local visibility/deduplication and reader error states.
This remains open even though local UI callbacks are now guarded.

Post-creation event hydration still calls `mapEventRows([data])` without passing
the captured account. It remains a separate next transport boundary. Other
bookmarks/host tools, approved design, staging/provider checks and physical
iPhone/Android tests remain in the main plan. No backend/provider/admin-account
change, commit/push, deployment or native build order occurred.

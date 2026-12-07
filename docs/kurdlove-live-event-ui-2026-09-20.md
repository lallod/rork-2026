# Package 33: account-scoped event caches and live RSVP UI

Date: 2026-09-20. Local implementation; not a whole-app completion claim.

## Scope and findings

The event list, details and their consumers used shared live query keys. The
list also accumulated asynchronous pages in screen state. RSVP could appear
saved before persistence was confirmed. These boundaries are corrected without
changing Supabase SQL, RLS, RPC implementations, provider settings or real data.

- All live list, paged-list, own-list and detail keys contain the account ID.
  Search, shared events in chat, report, creation and deletion invalidations use
  the same account namespace. Flat and paged lists have distinct key shapes.
- The list uses the existing TanStack infinite-query implementation. Pages are
  bound to account and filters, IDs are deduplicated for display, and rapid
  next-page requests do not restart the same request.
- A shared `useLiveEventRsvps` hook handles live RSVP in list and detail. Its
  immediate per-event lock prevents duplicate starts within that controller.
  Account, target/filter, enabled-state and unmount changes invalidate callbacks.
- RSVP is not optimistic. The existing transport must return an exact event and
  desired-state acknowledgement before the UI shows success. Failed attempts
  retain the desired state, so Retry does not inadvertently reverse the action.
- Confirmed responses update matching account caches while preserving event
  metadata and infinite-query page parameters. Cache/refetch failures after a
  confirmed write do not become false write failures. A local confirmed fallback
  remains until a fresh event snapshot arrives.
- Buttons expose pending/disabled states, including web `aria-busy`, and show
  translated Saving/Retry feedback. Existing layouts and feature access remain.
- The Sorani catalog excludes the internal cache token `detail` only when its
  sole source file is `lib/api/queryKeys.ts`. Visible or mixed occurrences are
  still catalogued; three regression cases cover that distinction.

## Verification

- `node scripts/live-event-ui-check.cjs`: **49/49 PASS** on final source.
  Actual hook/screen callbacks, real TanStack QueryClient and InfiniteQueryObserver
  with isolated account/transport fixtures cover late pages, account return,
  target/filter changes, duplicate starts, strict acknowledgements, retry intent,
  metadata preservation and post-confirmation cache/refetch errors.
- `node scripts/live-event-ui-visual-check.cjs`: **12/12 PASS** on final source.
  Widths 320/360/390, English/Sorani, light/midnight. Extracted actual EventCard
  and detail RSVP controls run with the actual hook, React Native Web and fonts.
  Pending/error/confirmed screenshots, minimum 44px button height, document
  overflow, account changes, retry intent and runtime/network errors are checked.
  This is component-level browser evidence with mocked providers, not a fresh
  authenticated whole-page or native-device acceptance run.
- Browser evidence: `.tmp/live-event-ui/results.json` and its 36 state images.
  Sorani 320px midnight error and English 390px light confirmed images inspected.
- The older 75-case RSVP transport suite now uses the actual shared hook for its
  screen-consumer cases; all 75 passed in the preliminary complete scans.
- Final normal Expo web export: PASS with authentication required and demo/E2E
  access disabled. All **71/71 signed-out routes PASS**, with no route failures.
- Final local scan: **105/105 PASS**, 34 other stages unrun by this invocation. Evidence: `tmp/master-scan/2026-09-20T10-54-43-351Z-af42e85d/results.json`, completed `2026-09-20T11:01:05.317Z` (UTC).
  This includes TypeScript/lint, prior RSVP/read suites, translations, security
  and local native-readiness checks. No remote CI or physical device acceptance
  is implied; browser and route runs were performed separately.

Preliminary scan history is retained rather than reported as a clean first run:
`2026-09-20T10-37-33-512Z-237d4d5a` passed 104 stages and failed the technical
catalog-token check, corrected above. `2026-09-20T10-45-20-453Z-851881fd` passed
104 stages and failed the artifact scan while a concurrent export was replacing
the output directory. The standalone artifact rerun
`2026-09-20T10-47-07-383Z-76495c63` passed. Neither preliminary run is final-source
full-suite evidence; the final build and scan are run without that output race.

## Candidate identity

All SHA-256 values below describe final source after the Retry-label correction.
The working tree contains older uncommitted work as well; the old remote HEAD
`69f658380854e2dad909d1345e044c22c5ed9fb8` does not represent this candidate.

| File | SHA-256 |
| --- | --- |
| `expo/lib/events/useLiveEventRsvps.ts` | `3CA554EAC8013F495A789ACDA94CD68AD3ECADEDF6AEBAA27E675E03B7756ABD` |
| `expo/lib/api/queryKeys.ts` | `985E966F55B6E44B45F181A87160746F882785FD442C3D3FF649840CB1E05A18` |
| `expo/app/events.tsx` | `363DA616B42E25FF8891BB6DB5D6C344689B050CBA49C5E2DE36031D7DBEF32A` |
| `expo/app/event-detail.tsx` | `A6DA5FBD0E218EB72BD9AEBF3765444EAF7C5E11841357477F47EE772FFA741C` |
| `scripts/live-event-ui-check.cjs` | `AAAD2598A61883FDFAC4FE0228C42B62B94D159D922072D4473123A8B2B40AF6` |
| `scripts/live-event-ui-visual-check.cjs` | `97B9468421E0C7F4E85EB97DC275C96F9A3A89C15B87D2278AD103A8CEF3B9F1` |
| `expo/dist/_expo/static/js/web/entry-6e6c398e9825c065d982e536a4d0afb2.js` | `8033FDDC0AA4E2D4D211432D5DB8FC10746B191131EF4F3C0BC3A038AE18CB53` |

`expo/` paths in this table are relative to `rork-2026-main/`. The export is a
local web artifact, not an Expo OTA update, signed mobile binary or deployment.
The main entry is 8,199,522 bytes. The artifact scanner passed eight text files,
including two JavaScript files, using patterns and decoded string literals.
It had zero configured known-secret values to compare. It excludes 34 PNGs,
one ICO and six fonts; it does not prove native binaries, Git history, binary
metadata, runtime injection, arbitrary obfuscation, data flow or token validity.

## Boundaries and next work

The lock and uncertain-result intent live in each mounted controller. They are
not a global cross-screen/cross-tab transaction or a durable restart journal.
Fresh snapshots remain authoritative. Server capacity/date rules, synthetic
reaction vocabulary and global-count contracts are unchanged.

Next confirmed defect: `deleteLiveEvent` accepts any truthy returned `id`, even
if it differs from the requested event. An isolated actual-source probe returned
a different ID and the function resolved successfully, without network requests
or real deletion. The function also resolves the current account later rather
than accepting the initiating expected owner. Next work binds delete transport,
strict acknowledgement/recovery and screen confirmation callbacks to that owner.
Post-creation hydration remains another separate account-lifecycle boundary.

Bookmark/share/host/waitlist flows, remaining approved design, durable recovery,
authenticated staging/provider checks and physical iPhone/Android acceptance
remain in the main plan. No backend/admin-account change, commit/push,
publication or native build order was performed for this package.

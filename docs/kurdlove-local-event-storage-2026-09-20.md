# Package 35: local event storage

Date: September 20, 2026. Local implementation only; no backend, real-user data, deployment, commit or push changes.

## Findings And Changes

The previous actual-source probe showed malformed JSON being replaced with `[]` during removal. The store also allowed unrestricted whole-list replacement, removed unrelated QA/similar records on creation, and reported successful deletion for missing or foreign records.

- Only a missing storage key means an empty store. Malformed JSON, invalid rows and duplicate IDs reject all reads/writes without changing stored bytes.
- Stored rows validate required fields, nonnegative safe-integer counts and optional domain fields. The valid `pending` status is supported. Legacy rows without an organizer remain readable and preserved, but cannot be deleted without an exact stored owner.
- One module queue serializes all reads, creates and removals within one JavaScript runtime. A failed operation does not poison the queue.
- New events are snapshotted before queueing. Existing identical IDs are no-op retries; conflicting IDs cannot overwrite rows. Unrelated records and unknown JSON metadata are preserved.
- Removed unused `saveLocalEvents` and `fetchLocalEventsForWrite` exports after checking all production consumers. There is no remaining exported full-store replacement path in this module.
- Removal requires an exact ID and exact organizer ID. Aliases are not accepted as ownership proof. Missing records are not proof of successful removal.
- If a storage write rejects, one read compares the complete intended serialized store. Only an exact match confirms success; no automatic second write occurs.
- Read-time QA filtering and similar-event deduplication are preserved as display behavior, without deleting stored records. Dedupe keys use structured field boundaries.
- Events, My Events and Event Detail distinguish local read failure from an empty list. Detail does not expose cached/fallback actions after failure. My Events disables removal until the local query is successful. Shared English/Sorani feedback provides retry with a 48px control.

## Verification

- `node scripts/local-event-storage-check.cjs`: **155/155 PASS**, actual-source store tests and evaluated screen guard expressions. Covers corruption, invalid inputs, optional fields/statuses, ownership, concurrent operations, input snapshots, metadata preservation, uncertain writes and recovery.
- `node scripts/local-event-storage-visual-check.cjs`: **8/8 PASS**, English/Sorani, light/dark, 320/390px. Uses the actual store, TanStack Query, feedback and localization with isolated storage/providers. Checks error/retry/recovery, unchanged malformed bytes, translated Sorani, 48px control, horizontal fit, zero page exceptions and zero network requests. Evidence: `.tmp/local-event-storage/results.json` and eight error screenshots. English 390px light and Sorani 320px dark screenshots inspected.
- An initial browser-test expectation incorrectly assumed TanStack Query retains `isError` during an initial-read retry. It changes to pending; the test now waits for the queued read and checks that the unchanged error reappears. No app guard was removed to pass this test.
- Existing event removal: **66/66 PASS**. Event/service upload recovery: **96/96 PASS**.
- `pnpm rork:check`: TypeScript and lint PASS.
- `pnpm i18n:check`: PASS, zero missing classified active-user strings. This is automated catalog coverage, not human linguistic approval.
- Fresh normal Expo web export with authentication required and demo/E2E access disabled: **71/71 signed-out routes PASS**. Main bundle `entry-020732aa0a620bd770328df1623fb7c4.js`, 8,205,696 bytes, SHA256 `8EE47733E15BC5491700A4E1CB750FFA11E658EEC68DE24403EF84F7135B2BB3`.
- Final local master scan: **107/107 PASS**, `testSimulation: false`; 34 other stages were not run by this invocation. Evidence: `tmp/master-scan/2026-09-20T20-32-22-062Z-0792dd3a/results.json`, completed `2026-09-20T20:38:44.045Z`. The artifact stage inspected the final bundle recorded above. This does not convert unrun staging/native/provider checks into passes.

## Remaining Boundaries

1. Secondary local event consumers still need coordinated failure handling: saved items on Profile, Search, Notifications, chat sharing and Report. An actual-source isolated probe of Profile's `canShowSavedItem` returned `true` for an event while `localEventsQuery.isError` was true. This was reproduced without network or real storage changes and is the next concrete task.
2. The separate `localEventVisibilityState.ts` store still maps malformed content to `{}` and uses unqueued read-modify-write. Review its writer/reader contracts together with those secondary consumers.
3. The creation form still creates a timestamp-based local ID per submission. Store-level same-ID retries are safe, but durable form identity and retry after an unknown write plus unavailable reconciliation are not solved here.
4. The queue is not a cross-tab/process transaction. External writers and independently loaded runtimes require a separate coordination contract. Local organizer checking is not server authorization.
5. A missing event on a later deletion attempt is intentionally not silently accepted. There is no durable deletion journal across restarts.
6. Live post-create hydration, older HTTP deletion contracts, bookmark/host controls, approved design work, staging and native/physical acceptance remain separate open items.

The focused browser fixture does not certify authenticated full routes, iOS or Android. No guarantee of whole-app completion is made.

## Source Evidence

SHA256 of the final focused files:

| File | SHA256 |
| --- | --- |
| `expo/lib/events/localEvents.ts` | `DD04A98522A93CD049BF45FB5F46897BA8395374CAF7145D5714D9A7030E79B6` |
| `expo/components/LocalEventFeedback.tsx` | `13D2122AB00D52C8751F09537BD87D867D52E6A406DE90A0FBF1CB75056D93F2` |
| `expo/app/events.tsx` | `74FCA59E6A35D832D1B2D9EEDADE3E40865CED6312AE003F0E8DFCD4BE4DE15F` |
| `expo/app/my-events.tsx` | `169EAEF4D6D6025A0B325B78CBDFB246D078044CEC62842E87AE50B954437258` |
| `expo/app/event-detail.tsx` | `2ED8796BCF71E66454F274E00D608E2737EEF0FE9D544912E10338D86C5EAFDB` |
| `scripts/local-event-storage-check.cjs` | `9FB21141B686C187358C6878B150E5992FAD9B863AD064C79F8F0ABC15073015` |
| `scripts/local-event-storage-visual-check.cjs` | `C87A81E2DFD0389C6B687AE583F7F342BC8E4BA9BB7E44237AC824E12407BDA7` |

The artifact secret scan covers eight text files, including two JavaScript bundles, with zero supplied known-secret comparison values. It excludes 34 PNGs, one ICO and six TTFs. It does not prove native binary/history/image/font metadata safety, runtime injection, arbitrary obfuscation, data-flow safety or credential validity.

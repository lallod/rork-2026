# Package 36: local event visibility and secondary screens

Date: September 20, 2026. Local implementation only. Backend, real-user data, provider/admin settings and publication are unchanged. No commit or push.

## Findings And Changes

The saved-list and notification predicates accepted events missing from their local source. Secondary screens could use stale event data after failed reads. The separate visibility store treated malformed data as an unrestricted empty map and used an unqueued whole-store replacement path.

- Only an absent visibility key defaults to an empty map. Invalid JSON, IDs, rows and statuses reject without changing bytes. Published, pending, hidden and reported are valid; only undefined legacy status or published is public.
- Visibility reads and updates share a single-runtime queue. Updates preserve unrelated rows and unknown metadata. Same-state writes are no-ops; uncertain writes reconcile against the exact complete serialized value, without automatic rewrite. The unused unrestricted save export was removed after checking callers.
- Profile saved items, Search, Notifications, Report and chat event sharing require successful event and visibility reads. Missing, hidden and pending events are not exposed by these local views. Other entity types remain available.
- Profile and notification callbacks recheck the rendered visible set before acting. Local event reports cannot fall back to a cached live event or submit when the local read failed. Report text/evidence remain untouched by the new guard.
- Local chat event titles/images come from the verified event, not stale URL/message metadata. Sending text or attachments with an unavailable event is blocked before message creation. A stale attachment callback cannot send an outdated shared context after the context changes.
- Chat provides explicit event removal without clearing the text draft or other shared-context fields. This removal is mounted-screen state, not persistent URL cleanup or cross-restart state. The send/image controls reflect the blocked state; the text field remains editable.
- Existing compact event feedback supplies retry for both reads. New chat copy and its remove-button label are translated into Sorani; the remove control uses the existing outline icon library.

## Verification

- `node scripts/local-event-visibility-check.cjs`: **94/94 PASS**. Actual-source store, visibility and notification logic plus extracted screen expressions/callbacks; in-memory storage and providers, no real account or database operations. Covers invalid stores/inputs, queue ordering/recovery, no-op updates, complete-value acknowledgement, prototype-like keys, status/read combinations, missing records, rejected unavailable navigation targets, report preservation and blocked/stale sends.
- `node scripts/local-event-visibility-visual-check.cjs`: **8/8 PASS**. Actual chat JSX/state expressions, visibility store, shared feedback and localization with isolated providers. English/Sorani, light/dark, 320/390px. Checks successful metadata, subsequent corrupt read, hidden event after retry, explicit dismissal, retained text, disabled sends, 44px-or-larger controls, horizontal fit, no page exceptions and no network requests. Evidence: `.tmp/local-event-visibility/results.json` and eight screenshots; Sorani 320px dark inspected.
- Initial test-harness defects were corrected: an optional hook prevented read-count increments, the callback shim invoked callbacks instead of returning them, and notification dependencies were missing. The app guards were not weakened to pass these cases.
- Regression checks: local event storage **155/155**, local saved storage **101/101**, notification read state **16/16**, report drafts **49/49**, report/media behavior **15/15 PASS**. The report tests now explicitly supply the new local-event-ready state; their original assertions are retained.
- `pnpm rork:check`: TypeScript and lint PASS. `pnpm i18n:check`: PASS, zero missing classified active-user texts. Catalog coverage does not establish human linguistic approval.
- Fresh normal Expo web export with authentication required and demo/E2E access disabled: **71/71 signed-out routes PASS**. Main bundle `entry-df8a28c5b5067baa75d35a071b64f92e.js`, 8,209,411 bytes, SHA256 `1097BE66B802FD355FC0256D44947ED08BD15350CF07156F2907D75679F50041`.
- Final master scan: **108/108 local stages PASS**, `testSimulation: false`; 34 other stages were unrun by the runner. Evidence: `tmp/master-scan/2026-09-20T20-59-07-809Z-29c09c40/results.json`, completed `2026-09-20T21:05:30.874Z`. The artifact stage checked the final normal bundle above. This does not certify unrun staging/native/provider tests.
- Artifact secret checks use text/decoded-string pattern matching, with two JavaScript bundles and zero supplied known-secret comparison values. They do not establish native binary/history/image/font metadata safety, runtime injection, arbitrary obfuscation, data-flow safety or credential validity.

## Remaining Boundaries

1. Next: local event creation identity and retry lifecycle. `create-event.tsx` still assigns `local-event-${Date.now()}` inside each submission. An unacknowledged write whose reconciliation also fails can therefore lead to a second ID on retry; store same-ID protection alone cannot fix the form. Review stable mounted identity, immutable payload, explicit uncertainty, then durable recovery separately.
2. Live post-create hydration/account binding, bookmark and organizer controls, older HTTP paths and other entity readers remain separate work. These changes do not certify the whole event feature or every app screen.
3. Visibility storage and its queue are local display state, not authorization or a cross-tab/process transaction. Independently loaded runtimes and external writers require another coordination contract. No server policy changed.
4. Previously saved message text is user content and is not removed when an event becomes unavailable. Only the structured event preview is hidden. Other message/attachment lifecycle and delivery guarantees are not certified by these tests.
5. Physical iPhone/Android, authenticated staging, provider delivery, accessibility on native platforms and the remaining approved design work are still open. Focused browser fixtures and signed-out route checks are not native or authenticated full-flow acceptance.

## Source Evidence

| File | SHA256 |
| --- | --- |
| `rork-2026-main/expo/lib/events/localEventVisibilityState.ts` | `A1BFB8A72A78986B1390C290C2DE7DB0A9F03E421EDDC24272781A6DF9C72731` |
| `rork-2026-main/expo/lib/events/publicEventVisibility.ts` | `FB49A71E8CFA073A6AF28AA71FC204C08AAC01E29DA12F63629DCE22A9799353` |
| `rork-2026-main/expo/lib/notifications/visibility.ts` | `D9AD0BDD264C99586CE24F6B9D33F90B8B72BB66BF47C8E6A54B5E967D317A30` |
| `rork-2026-main/expo/app/(tabs)/profile/index.tsx` | `6F43C8AECCDE0F1E29528D5D2ED1D793964860D08E5E80A70F98CBEB859DA1D0` |
| `rork-2026-main/expo/app/search.tsx` | `D0A1810206760EBEDFFAE4FEA2EE548AD71D12B177A96B1DFAADDEA7CD8BD170` |
| `rork-2026-main/expo/app/(tabs)/notifications/index.tsx` | `F76E0BF8B6443B3059A5D3E4175ADC756F38D7C674B6AAB385FA7A0E3427D58E` |
| `rork-2026-main/expo/app/report.tsx` | `D025EF63A339157BA12E6308102F792BCB1CE1BAA351FB5273EEFE4DD9B06472` |
| `rork-2026-main/expo/app/(tabs)/messages/chat.tsx` | `46E63BD57D953DE1727CCCC8B435FC42F57FF9281C1713788F125B5B4B609AD2` |
| `scripts/local-event-visibility-check.cjs` | `04AFD66CDDC0E66AC4711648FAB9211E19329C2520E8788835099AE59A7C2FE3` |
| `scripts/local-event-visibility-visual-check.cjs` | `58767A8AAB5BE784A034B7E8BD11A2C1559BD774023151A7D7F38ED65125E132` |

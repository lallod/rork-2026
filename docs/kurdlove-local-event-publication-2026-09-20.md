# Package 37: local event creation recovery

Date: September 20, 2026. Local implementation only. Backend, real-user data, provider/admin settings and publication are unchanged. No commit or push.

## Findings And Changes

The local Create Event form generated a timestamp ID inside each submission. If storage committed but acknowledgement and reconciliation both failed, another submission could create a second ID. Existing same-ID store protection could not prevent that form-level duplicate.

- A mounted draft now retains a UUID-based publication ID and an immutable submitted payload before attempting storage. Duplicate callbacks are synchronously locked.
- An uncertain result keeps the submitted fields locked and changes the action to Check saved event. This action only reads the exact ID; it never automatically creates or overwrites a record.
- A matching record and owner allow navigation to the confirmed event. A confirmed absent record unlocks editing; a separate explicit submission keeps the same ID. A late conflicting record, malformed storage or failed read preserves the draft and stored bytes.
- Recovery runs before new-submission validation, so an already-saved event can still be checked after its start time passes. A new submission still requires a future date and valid fields.
- Account changes prevent late UI/cache/navigation effects. Pending recovery checks its original owner before reading. Confirmed creation does not become a second write if list refresh, cache update or navigation fails.
- Cache updates use local event keys. The pending state participates in unsaved-draft protection, and its copy explicitly asks the user to keep the screen open.
- New recovery copy is translated into Sorani. Visual review also identified four missing standard-category translations: Cultural, Film, Food and Art. They are now translated without changing stored category values.

## Verification

- `node scripts/local-event-publication-check.cjs`: **28/28 PASS**. Actual form callbacks/expressions and local store, isolated providers and in-memory storage. Includes committed/rejected writes, lost acknowledgements, absent and conflicting recovery, corrupt data, late writes, owner changes, repeated clicks, picker locks, cache/navigation failures and expired-event recovery.
- `node scripts/local-event-publication-visual-check.cjs`: **8/8 PASS**. Actual Create Event screen, store and localized components with isolated navigation/account/media providers. English/Sorani, light/dark, 320/390px. Checks locked inputs, retained draft, read-only recovery, same-ID explicit resubmission, all six production default-category labels, translated pending/action copy, at least 44px submit height and full viewport bounds, no horizontal document overflow, page exceptions or network requests. Evidence: `.tmp/local-event-publication/results.json` and eight screenshots. Sorani 320px dark and English 390px light screenshots inspected.
- The browser fixture does not exercise native pickers, keyboard/safe areas, real provider authentication or the actual leave-confirmation dialog; those providers are isolated. Browser results are not physical-device acceptance.
- Existing creation-draft **66/66**, publication **62/62** and event/service **96/96** regression cases passed during implementation. The creation fixture supplies the new recovery state; original assertions remain intact.
- `pnpm rork:check`: TypeScript and lint PASS. `pnpm i18n:check`: PASS, zero missing classified active-user sources. This is catalog coverage, not human linguistic approval. The source-inventory guard now checks the ten publication warnings by screen, including the additional local recovery branch, and requires all to remain translatable.
- The new behavior suite is registered as `active-app:local-event-publication-check` and as the `local_event_publication` local master stage.
- Fresh normal Expo web export with authentication required and demo/E2E access disabled: **71/71 signed-out routes PASS**.
- Final master scan: **109/109 local stages PASS**, `testSimulation: false`; 34 other stages unrun by the runner. Evidence: `tmp/master-scan/2026-09-20T21-25-48-478Z-ac54c19d/results.json`, completed `2026-09-20T21:32:13.557Z`. The artifact stage checked the final normal bundle recorded below. This is not a remote CI run, deployment or staging/native/provider acceptance.
- Artifact secret checks use text/decoded-string pattern matching across two JavaScript bundles and zero supplied known-secret comparison values. They do not certify native binaries, history, image/font metadata, runtime injection, arbitrary obfuscation, data-flow safety or credential validity.

## Remaining Boundaries

1. Next: live post-create hydration. `createLiveEvent` currently calls `mapEventRows([data])` without its initiating account. That mapper falls back to the shared client and omits its account-dependent validation and media binding. This source-level gap is not repaired or claimed exploited by this local package.
2. Draft identity and submitted payload survive retries only while this form remains mounted. App termination, reload and navigation away do not persist the draft or pending publication snapshot. Durable recovery and its privacy/retention contract remain open.
3. A same-ID row with different metadata is retained as a conflict rather than silently accepted or overwritten. Independent processes/tabs and external writers are not covered by the single-runtime storage queue. Local owner IDs are not server authorization.
4. Legacy HTTP paths, other entity lifecycles, the remaining approved design work and authenticated staging/provider/native acceptance remain open. The full app is not certified complete.

## Final Evidence

Normal main bundle: `entry-fd0519881092b9a997777f906a77117a.js`, 8213066 bytes, SHA256 `B8C1C551A9B9D78AFDE5EEF5D74B8D5C216D4E10AA97ABDA6A1614FAED3B04C8`.

| File | SHA256 |
| --- | --- |
| `rork-2026-main/expo/app/create-event.tsx` | `D5D967A69BCF4818BF28BEFBAB96B4C71AF4F20B3A99F5A75EE2F3902FDBB9BB` |
| `rork-2026-main/expo/lib/i18n/soraniManual.ts` | `A166D97335569E74C4A0CD6673A815E9A3E2548555B8366CE98D0AF91731C60B` |
| `scripts/local-event-publication-check.cjs` | `EEBC95405DB671E83694A4ED7D990EBFE0D1E8C79070CFDC9731354AB20FA9A8` |
| `scripts/local-event-publication-visual-check.cjs` | `5F8DC6B7D53205D7E56A60F6757B7C3CE3D57AF0FEEC3BDA585CB2FB77C14831` |
| `scripts/creation-draft-safety-check.cjs` | `D1E4755D1C6A7237C74F27734357DE4E38842D2199327A116BAD7BBE1CF59234` |
| `scripts/i18n-source-inventory-test.cjs` | `EE0344B6A689782509BF1FEFF36D6081F79B4411C8736B485B0B5E4BC71673AC` |

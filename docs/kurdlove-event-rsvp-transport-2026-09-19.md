# KurdLove: account-bound event RSVP transport, package 30

Date: 2026-09-19. Status: locally verified. No publication or whole-app acceptance.

## Finding And Changes

The ordinary Supabase branch of `rsvpLiveEvent` discarded its initiating `userId` and resolved the current user later. Package 29 reproduced expected owner A becoming written owner B with isolated actual-source execution. No real request or account was used.

- A focused `eventRsvps.ts` transport now uses the existing `withPublicationAccount` scope and fixed-token client for preflight, mutation, own-row confirmation, attendance summary and final availability check. Account departure, including leave-and-return, rejects the result and disposes the listener.
- Only approved, nondeleted, matching events proceed. Upsert explicitly names the `(event_id,user_id)` conflict key; cancellation filters both identifiers. No SQL/policy/capacity changes.
- A thrown or returned write error is followed by one read of the owner's exact state, not another write. Missing data is only valid cancellation when it is explicitly `null`. Wrong owner/event/status, missing or duplicate summaries, inconsistent current status, negative/fractional/unsafe counts and coercible objects cannot confirm success. PostgreSQL bigint decimal strings are accepted only as safe nonnegative integers.
- The return contract is the minimal `{id,isRsvp,attendees}` confirmation. This avoids unrelated media/profile hydration through the global client after an ordinary RSVP. Both consumers merge it into their existing event, preserving title, images and other fields, including newer cached metadata.
- AI and legacy HTTP responses use the same strict confirmation shape. Their transport paths otherwise remain unchanged; this is not a claim that the legacy HTTP account or AI hydration contract is complete.
- Existing community tests now require the initiating owner to match, instead of expecting a mismatched identity to be silently replaced. A new negative test protects that behavior. The AI fixture now changes its engagement state after RSVP instead of returning the old state while claiming success.

## Verification

- **75/75 new isolated checks PASS** using actual source and actual account-scope helpers with in-memory transports. They include both directions, repeated desired state, foreign attendees, account changes at every request, signout/return, lost acknowledgements, malformed confirmations, errors and the actual consumer merge callbacks. No network, PostgreSQL/RLS, capacity concurrency or native lifecycle test is implied.
- Existing **14/14 event client checks** and **105/105 synthetic activity checks PASS**.
- Final-source TypeScript and lint PASS, including the primitive-type guards.
- Fresh normal export PASS with test/demo access disabled and authentication required; **71/71 signed-out routes PASS**, no route failures. This verifies signed-out boundaries, not authenticated acceptance of all screens. No new visual design is introduced; authenticated browser and physical/native RSVP testing are not performed in this package.
- Current language stage PASS: 702 inventoried files, 3,094 classified active user-visible sources, zero missing translations and 12 font checks. This is not human Sorani or native font approval.
- Final full local master: **102/102 PASS**, 34 other stages unrun; completed `2026-09-19T21:36:50.838Z`, `completed: true`, `testSimulation: false`. Evidence: `tmp/master-scan/2026-09-19T21-30-29-115Z-0232117b/results.json`. This is not staging/native/physical acceptance.
- The first full scan found a stale static marker requiring `event_rsvps` access inside `events.ts`. The marker now checks delegation plus the helper's account-bound reads/writes, conflict key and confirmation requirements. The focused static check passes (76 production functions). The failing first run is not presented as a green scan.
- First full-run evidence: `tmp/master-scan/2026-09-19T21-24-30-661Z-86d00c46/results.json`, 101 PASS / 1 ERROR (the stale marker), 34 unrun. The complete repeat above passed after correcting that guard.

## Remaining Work

1. Bind ordinary event list/detail/own-event readers and their enrichment calls to the initiating owner. Current live query keys are not owner-scoped, and reads still use global clients; this package does not fix those readers.
2. Update the two live RSVP consumers: immediate locks, account/target-scoped state and callbacks, confirmed rather than optimistic status, preserved retry intent, cache failures after confirmed writes, and stale pagination/refetch protection. Their metadata merge is fixed here, not their entire lifecycle. A cache failure can still be presented as failure by the old handler.

   Confirmed next UI finding: isolated execution of the actual `handleRsvp` with an unresolved transport promise produced `{beforeAcknowledgement:{notices:["RSVP saved"],going:[true]}}`. No network or user data was used. This handler still needs correction; the transport package does not claim it is fixed.
3. Review organizer/capacity/date/visibility parity, event deletion, simulated host controls, durable recovery, AI and legacy HTTP contracts separately. Fixed-token requests already accepted by the server may finish after account departure, but this transport does not return them as current results.
4. Run disposable-account staging tests and real iPhone/Android tests before release approval. Keep the current single administrator/MFA and existing server contracts.

No backend/SQL/RLS/RPC, provider/admin/auth setting, real user data, commit/push, deployment or native build order changed.

## Evidence

Normal entry: `entry-5cda5ee7924bb6fbf9950a90de783e53.js`, 8,194,023 bytes, SHA256 `ECCF8CD33FAB0E0A30A23CFF18BA00CD66BF22F8D8CCE03166BDC479B84E293F`.

The artifact pattern scan passes on this normal export, including two JavaScript bundles. Known secret values checked: **zero**. It does not cover native binaries, Git history, image/font metadata, runtime injection, arbitrary obfuscation, endpoint data flow or credential validity. Excluded assets: 34 PNGs, one ICO and six TTFs.

| Source (root-relative) | SHA256 |
| --- | --- |
| `rork-2026-main/expo/lib/api/eventRsvps.ts` | `4D0A3502DF0A6AF48CF405E9E0C78F8DFC17A4F4A67B32B3159CF7DF6D8B0D4A` |
| `rork-2026-main/expo/lib/api/events.ts` | `E247C9E9260156D73BD47D759C6C5A5E8290876B2B5C5F1E10E48E30D1C3AAC2` |
| `rork-2026-main/expo/app/events.tsx` | `192B7BA12DF86EC1AC5594F12393D10A594600DCC40EBE56703FE01A5CF53AE9` |
| `rork-2026-main/expo/app/event-detail.tsx` | `97052A008AD3E685A5181D4C07834C8970DC9585ED81F6E73B7CA0678EFBE4D2` |
| `scripts/event-rsvp-transport-check.cjs` | `DBD527B52C715D8CC952254A63147896BF5833A0E5C1B3EA03055F9159866368` |
| `scripts/community-client-behavior-check.cjs` | `D81FC2191609F939AB593B2DE435BF40DD6C776D31F722BC5712A0665736FD3D` |
| `scripts/lib/community-client-fixture.cjs` | `01292BD4D718D81F83C6D43770A1B137A5D15539EF1B2DBC87A0E5AB5FA333F3` |
| `scripts/synthetic-activity-safety-check.cjs` | `9A61FBCC0D33961128FAAC670C63D7681137E03D85CF9ECB382DEC2BD113B214` |
| `scripts/supabase-live-surface-check.cjs` | `9497E5C4D91BB8092CA10FCAE31BF407CC7534E3DF80AB49A171423AEB52D725` |
| `scripts/master-scan-runner.cjs` | `7CC8E940E41BFC8E6C047A8A1EB7CD66198C8FE0DAA2CFB0BA6F8AA2BF178597` |
| `package.json` | `C681C74C03C121D189E4FCB232F1DDE9B44786DFFB7C8A8C903C71450BFD4E44` |

Final source hash recheck: all 11 entries above match. HEAD remains `69f658380854e2dad909d1345e044c22c5ed9fb8`; no changes in `supabase` or `apps/web/app/api`. Existing server on port 8098 (PID 18836) returns HTTP 200; temporary test ports 8094/8095 are closed. Scoped diff whitespace checks pass. Preexisting unrelated workspace edits are preserved.

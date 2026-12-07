# KurdLove: local event RSVP storage, package 29

Date: 2026-09-15; verification record finalized after interruption on 2026-09-19. Status: locally verified. Not whole-app, staging or native acceptance.

## Scope And Findings

The current local RSVP reader treated malformed JSON as an empty store and the next write overwrote it. Actual-source isolated probe before editing: `{isolated:true,network:false,before:null,writes:1,originalPreserved:false}`. The list and detail screen also optimistically changed RSVP/counts before persistence; their separate query keys could disagree after navigation.

## Implemented

- Strict validation of the complete shared store, including foreign rows, identities, boolean state, valid dates and duplicate owner/event pairs. Only a missing key means empty. Corrupt data are preserved, not filtered, reset or repaired automatically.
- One in-runtime queue serializes all reads/writes across owners and events. Failed work does not poison the queue; reads consume cancellation before/after storage. One owner-wide read replaces a read of the whole store per event.
- Explicit desired-state writes are no-ops when the existing row already matches. False rows are retained because they override an event's initial RSVP state. Other owners, row order and unknown metadata survive edits. Prototype-shaped keys are ordinary own properties.
- Shared `useLocalEventRsvps` controller uses an owner-wide query and account/target-scoped callbacks. Immediate per-event locks stop double starts, different event actions can queue, lost acknowledgements retain desired intent, and cache errors after persistence are not presented as RSVP failure.
- List/featured card/detail show only confirmed local changes. The list derives current RSVP/counts directly from the shared query rather than copying local state in an effect. Detail uses the authoritative Supabase auth owner for any local fallback under live mode.
- Compact English/Sorani error feedback has a 48x48 retry button. Read failures block RSVP without claiming that saving is busy; write failures retain the prior confirmed state and allow an explicit same-intent retry. Existing event images, content, live transports and other actions remain.
- Detail feedback is bound to account/mode/event, and beginning a local bookmark action clears the previous RSVP notice so its confirmation is not hidden. Boolean checks prevent inherited object properties from being mistaken for a stored RSVP.
- Three strings were added to the existing Sorani catalog. No dependency or backend change.

## Verification

- 88/88 isolated actual-source checks PASS: malformed stores/foreign rows, invalid arguments, metadata, explicit false, prototype-shaped IDs, duplicates, failure/retry in both directions, queue order, aborts, immediate locks, account/target departure/return, read state, bad confirmations, cache failures and both consumers.
- Initial TypeScript return type was corrected. Final-source TypeScript and lint PASS without warnings. Initial lint found the featured button still referenced its old pending state. Its wiring is now corrected and protected by a regression assertion.
- First preliminary English browser pass: two selected cases passed, two failed. Failures identified the stale featured-button disabled state and a previous RSVP notice hiding bookmark confirmation. Both were fixed. An intermediate build was stopped before completion to include scoped notices and the boolean guard; it is not test evidence. Only the fresh final-source matrix below will establish the browser result.
- Fresh final-source browser matrix: **24/24 PASS**, four selected cases at each of English/Sorani 390x844 and 320x640, English 360x640 and 1280x900. Cases cover corruption/recovery, lost acknowledgements in both directions across detail/featured/regular cards, list-detail-list consistency, prior local-bookmark regressions and existing detail actions. 110 other scenarios per invocation were not selected. Existing repo Playwright harness is used; agent-browser is unavailable locally.
- Visually inspected Sorani 320px detail read-error and regular-card recovery, and English 390px featured recovery. The compact feedback and retry control fit without overlap; existing event images and controls remain. English fixture titles/descriptions are content, not evidence of missing UI translation. These screenshots are browser emulation, not native or human Sorani approval.
- Fresh normal export PASS with `ALLOW_DEMO_ACCESS=false`, `ENABLE_E2E_AUTH=false`, `REQUIRE_AUTH=true`; **71/71 signed-out routes PASS** with expected authentication/welcome gating, no page errors or horizontal overflow. These are access-boundary checks, not authenticated acceptance of all 71 screens.
- Current master-run language stage PASS: 701 source files inventoried; 3,095 classified active user-visible sources, zero missing catalog translations; dynamic coverage, portability and 12 font checks PASS. This is classified-source coverage, not human linguistic or native shaping approval.
- **101/101 default local master stages PASS**, 34 other stages unrun by this invocation. Browser and route checks ran separately as recorded above. Evidence: `tmp/master-scan/2026-09-15T14-17-37-484Z-62bd53c2/results.json`, completed `2026-09-15T14:22:57.585Z`, `completed:true`, `testSimulation:false`. This is September 15 evidence, not a claim of a new September 19 full scan.

## Evidence

- Browser screenshots: `rork-2026-main/expo/.tmp/local-event-rsvp/<language>-<width>x<height>/`, local ignored artifacts.
- Final fixture entry: `entry-b38aa69fa868163cf11ca6ed8eb339f2.js`, 8,190,703 bytes, SHA256 `786B16270791986BE4131BA1E976791E58D9F2AA59143546853DD3FFDA030E59`. This is the local-fixture build, not the later normal export.
- Final normal entry: `entry-e890af6bc8c25b9aaa602c4eba0c427a.js`, 8,192,036 bytes, SHA256 `5049a1c64345de141d5190b933c6ec3e105c1f2e14309dccfefb44b981a7218f`.
- The current master artifact scan passed on this normal export: eight text artifacts (including two JavaScript bundles), expected public Supabase project/origin, zero pattern findings. **Known secret values checked: zero.** This is not proof against arbitrary secrets/obfuscation, runtime injection, endpoint data flow or valid credential leakage. Native binaries, Git history and image/font metadata are outside this scan; 34 PNGs, one ICO and six TTFs were excluded.
- Screenshot SHA256: `ckb-320x640/detail-read-error.png` = `19FD5D181D4386072CE1713AB4374E974D95A651F974C447058E0EB8EF9CEE70`; `ckb-320x640/regular-recovered.png` = `8CEDC6E77AEA415492607B8BC05D42D5D3F380753784B22B547BBC9B96065E17`; `en-390x844/featured-recovered.png` = `93F0F2384089C411B5F76D5E9BA1A6DCC1D15AAC5F80364485FE40914919B075`.
- Source hashes below were rechecked unchanged after the browser run. Scoped diff/whitespace checks passed. At verification, HEAD remained `69f658380854e2dad909d1345e044c22c5ed9fb8`; backend directories had no changes. Existing dev server 8098 (PID 18836) returned HTTP 200; test ports 8094/8095 were closed. These are recorded September 15 observations, not a guarantee of current server uptime.

Final source SHA256 (same source as the 24-case browser matrix):

| File (Expo-relative unless specified) | SHA256 |
| --- | --- |
| `lib/events/localRsvps.ts` | `128916AC475E7E958B610E5B2CC2ACABFB5D8CC8560BB42F4B27063A8A433E8F` |
| `lib/events/useLocalEventRsvps.ts` | `2B257C27A8FD398475C604D3393D8523478DA16FBED36D3A7A4520B6356A4AA6` |
| `components/LocalRsvpFeedback.tsx` | `00F4280EEB24A5FECF0D99D15F755CB87A43D62A5F2276DDEABA54BC62213272` |
| `app/events.tsx` | `CE27341C537EAC2AEBCC7788DCA89E8685DCDCC5583CE8C7507293AF47AD6178` |
| `app/event-detail.tsx` | `9FA49FBA35404F89E69B2B4E70FCC50F68662A660CE98505C4BC93DCD84869A4` |
| `lib/i18n/soraniManual.ts` | `CCEE8B5E195F67FF8E25BA8B60228BA8417D1F1084722B14FCAD580EBDB0A06C` |
| `scripts/web-interaction-smoke.cjs` | `4E139C1BD2D1A588050C578E0B0037F688651421D041EBAA0C2E7B5B61EC2600` |
| Root `scripts/local-event-rsvp-storage-check.cjs` | `FD1156EB573443581AE6767E658CFF14770E0BAB3EA4A3112A6ED7E77F4AE1E2` |
| Root `scripts/master-scan-runner.cjs` | `5037F9F41BA3BFFD10B52B25EFB9BC5C3168EC0B3A186F8384CDDDB2DBE9E5F6` |
| Root `package.json` | `DE39A77FFCE908B25F3E2C40CB9524DFFE2C55512D28423B688B649DC3E5B3CF` |

## Open Boundaries And Next

- Queueing is in one JavaScript runtime, not an atomic cross-tab/device/process transaction. Accepted old-owner writes may finish after departure, but cannot run current UI callbacks. Retry intent is mounted-memory-only, not a durable journal. No storage encryption, repair UI, automatic cleanup or schema migration is added.
- These are local RSVP changes, not confirmation of a real event reservation or payment/capacity guarantee. Capacity/date policy, organizer/list parity, event visibility/retention and local draft-event storage are separate checks. Existing simulated host check-in/waitlist controls are not upgraded by this package.
- Live RSVP remains next. Current `lib/api/events.ts` ordinary Supabase path ignores the requested `userId`, asks for the current account later and writes with it. Actual-function isolated probe: `{isolated:true,network:false,expectedOwner:"account-A",writtenOwner:"account-B"}`. No real account or network was touched. Bind transport, reads, confirmation and both live consumers to the initiating account; review lost acknowledgements, late callbacks and pending locks. AI/live legacy HTTP paths also need their own contracts. This package does not claim that gap is fixed.
- Older generic feedback styling, narrow Feed/profile layout, approved Dating/admin design, remaining lifecycles, staging/provider and physical/native tests remain open.
- No backend/SQL/RLS/RPC, auth/MFA/admin settings, real user data, commit/push, deployment or native build order changed.

This package does not establish that the whole app is complete or ready to publish.

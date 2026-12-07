# Package 50: malformed event recovery and truthful scratch cleanup

Date: 2026-09-21. Focused local verification, not whole-app release acceptance.

## Changes

- Structurally invalid saved event records, native envelopes, oversized stored envelopes and malformed deletion markers now produce a sanitized typed recovery error. Invalid owner/project/schema records remain untouched.
- The event recovery screen distinguishes that state from a temporary storage failure. It offers retry and the existing Help section, without including raw data, private paths or identifiers in navigation.
- Replacement event creation and draft discard remain unavailable for unreadable records. Support navigation checks the initiating account and pending-operation guard. There is no automatic reset or guessed repair.
- Temporary storage access failures, unavailable secure storage and cryptographic failures are not diagnosed as structural corruption. They retain the retryable generic error path.
- A failed deletion of an old scratch image now returns `skipped`, including partial-cleanup cases, instead of incorrectly returning `complete`. A subsequent pass can retry remaining files. Final images and referenced files are still protected; deletion eligibility is unchanged.
- Added Sorani heading and explanatory copy. The help screen uses existing themes, outline icons, scrollable content and minimum 48-point action targets.
- The Sorani catalog generator skips byte-identical CSV, summary and runtime output. Changed content still writes, and write failures still propagate. Added regression assertions for those behaviors.

## Verification

| Suite | Result |
| --- | --- |
| Local event recovery | 80 PASS, including 17 added cases and stronger existing malformed-data assertions |
| Local event account deletion | 51 PASS |
| Native event cover cleanup | 43 PASS, including partial failure/retry |
| Native event cover preparation | 37 PASS |
| Local cleanup status | 29 PASS |
| Local event publication | 28 PASS |
| Focused behavior total | 268 PASS |
| Browser recovery/help scenarios | 24 PASS, zero captured browser errors or external requests |
| TypeScript and lint | PASS |
| Active Sorani coverage | PASS: 3,119 identified user-visible sources, zero missing |
| Active language review and catalog portability | PASS |
| Sorani font contract | 12 PASS |
| Web/iOS/Android JavaScript exports | PASS |
| Whitespace diff check | PASS |

Browser evidence is under `.tmp/local-event-recovery/`, including `results.json` and the eight `*-help.png` screenshots. It exercises the real screen, gate, web journal and local event store with isolated providers/storage. Checked English/Sorani, light/dark, 320/390px widths, action geometry, overflow, preserved bytes, support destination, and distinct transient failures. The Sorani dark 320px screenshot was visually inspected. It is not physical-device acceptance or a live support-service test.

The first browser run caught test remount synchronization; waiting for the prior test view to detach fixed it without changing product behavior. Two translation runs hit local filesystem rewrite errors; identical-output write avoidance and generator regressions resolved them. Coverage subsequently passed without reducing its scope.

Final exports: `tmp/event-recovery-help-final`. Entry hashes: web `52aff5324f6601fb006ff2c664a420b5`, iOS `84ef8d8b0688ba8dd3a4c115dcde6adc`, Android `510a211a8401d0882dc7ced9137d4d4a`. Authentication was required, with demo and E2E access disabled. Exports are unsigned JavaScript bundles, not physical/native app acceptance. The existing Sentry organization/project warning remains.

## Still Open

- Deliberate repair/reconciliation of malformed records and deletion markers; this package supplies a safe help path, not a repair service.
- Equivalent malformed-record help review for story and verification journals, especially missing keys and undecryptable data.
- Authoritative shared/final-media ownership across journals, published content and separate runtimes. Uncertain final images are still retained.
- Total storage failure before durable intent, process death, backup/reinstall behavior and physical filesystem acceptance.
- The wider app/admin, authenticated two-account staging, design, provider and physical-test plan.

No fresh full master scan or 71-route normal-build sweep was run in this package. Package 49 route results are historical. No backend/provider changes, real account/data mutation, commit, push, publication or store submission occurred.

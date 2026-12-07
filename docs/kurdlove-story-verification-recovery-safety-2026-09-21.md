# Package 51: Story And Verification Recovery Safety

Date: 2026-09-21. Status: focused locally verified, not release acceptance.

## Implemented

- Malformed story recovery entries expose a SHA-256 fingerprint of the exact storage key and observed contents, not the raw malformed data. Removal requires that fingerprint, an exact owner/project prefix and a UUID request suffix.
- Removal rejects replaced valid records and changed malformed records. A final storage reread after hashing catches changes during the asynchronous digest operation. Missing records are an idempotent no-op. Unknown key suffixes remain untouched.
- Story retry now refetches local recovery state instead of redisplaying an error without reading again. Existing account and busy guards remain.
- Invalid saved verification data has a typed error. The resume query distinguishes unreadable data from unproven legacy ownership and transient storage failures, while preserving account-departure and retirement guards.
- Unreadable verification attempts display support/retry help and keep replacement selfie selection/submission blocked. Saved information is not reset. New copy is translated into Sorani.

## Verification

369 focused behavior cases passed:

| Suite | Cases |
| --- | ---: |
| Story publication journal | 59 |
| Story account deletion | 31 |
| Story upload recovery | 38 |
| Direct story recovery | 42 |
| Local cleanup status | 29 |
| Verification project recovery | 72 |
| Verification recovery behavior | 53 |
| Verification account deletion | 45 |

23 cases were added across the story journal and verification project suites; existing cases were also strengthened.

40 isolated browser combinations passed: 24 story notice combinations and 16 verification combinations across English/Sorani, light/dark and narrow/wider mobile widths. Story controls also passed three busy/hidden-state checks. Verification fixtures exercise extracted rendering/styles with controlled query/router state. These are not authenticated route or native-device tests.

Evidence:
- `.tmp/story-recovery-ui/results.json`
- `.tmp/verification-recovery-ui/results.json`
- `.tmp/verification-recovery-ui/ckb-midnight-320-unreadable.png`

Final TypeScript and lint passed. Font contract checks (12), dynamic Sorani checks (237 patterns), inventory/catalog portability and active-app review passed. Coverage reports 3,121 identified active user-visible sources with zero missing translations. This is coverage of the classifier's identified scope, not proof of every possible runtime message or linguistic quality.

Final unsigned JavaScript exports passed with authentication required, demo access disabled and E2E authentication disabled:
- Web: `2ff92e143133a79a6522b5122be6abad`
- iOS: `b6266930f648ed41386c945e090f0f2c`
- Android: `7d404ff76d7e2b6353e5f698976bea3b`
- Output: `tmp/story-verification-recovery-final`

The existing Sentry organization/project configuration warning remains open. A Windows compressed-file rewrite error interrupted one intermediate language-report run; the final rerun completed successfully without weakening checks.

## Boundaries And Remaining Work

- Story serialization is same-runtime. AsyncStorage does not provide transactional compare-and-delete across runtimes; the final reread is a best-effort guard, not atomic cross-runtime protection. The fingerprint binds a confirmation to observed data; it is not an authorization credential.
- No remote records, shared media or actual user accounts were deleted. No backend, provider, credentials or security-policy settings changed.
- Administrative reconciliation for retained/unproven records and authoritative ownership/lifetime for shared media remain open.
- Malformed story retirement markers still need a separate recovery/help review; this package does not resolve every malformed-storage scenario.
- Visual inspection found existing truncated Sorani trust-signal labels on the narrow verification fixture. This remains a polish item. Font-contract checks do not prove native shaping or fallback behavior.
- No fresh full master scan, full route sweep, authenticated two-account staging checks, signed native build or physical-device acceptance was performed.
- Broader app/admin plan items remain open. Nothing was committed, pushed, published or submitted to stores.


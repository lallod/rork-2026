# Package 49: local recovery cleanup status

Date: 2026-09-21. Status: implemented and focused locally verified; not release acceptance.

## Implemented

- Added anonymous device-level `idle`, `checking` and `pending` status for event, story and verification recovery cleanup. No account IDs, names, media paths or raw errors enter the public status.
- Accepted account-deletion cleanup now reports its eventual local outcome without extending the existing five-second sign-out wait or claiming final server deletion.
- Startup, foreground, web-online and manual retries share one coordinator. All three journals must explicitly confirm completion. Rejected, malformed or unresolved cleanup cannot be presented as complete.
- A completed older check cannot clear a newer failure or an unfinished direct cleanup operation. Repeated checks are deduplicated.
- Added a compact notice for known signed-out sessions only. Slow cleanup appears after five seconds; failed cleanup offers retry. Signed-in, unresolved and failed session-restoration states hide it. A stale callback cannot start work after an account switch.
- Added English/Sorani copy, a 48-point minimum retry target, safe-area spacing and light/dark treatment. The notice does not prevent normal use of the app.
- Translation inventory generation now skips identical CSV rewrites. Regression tests cover missing, unchanged, changed, quoted and failed-write cases without weakening inventory checks.
- Registered the new behavior suite in the package scripts and local master-scan runner. No fresh full master scan was run in this package.

## Verification

| Check | Result |
| --- | --- |
| New actual-source cleanup/status behavior suite | 29/29 PASS |
| Existing focused journal, auth, deletion and verification regressions | 484 PASS |
| Isolated browser notice matrix | 8/8 PASS, plus 6 lifecycle checks |
| TypeScript and lint | PASS |
| Script integrity / master-runner tests | PASS |
| Source inventory and active Sorani coverage | PASS: 3,117 identified user-visible texts, 0 missing |
| Dynamic translation / active review checks | PASS |
| Sorani font contract | 12/12 PASS |
| Final web, iOS and Android JavaScript exports | PASS |
| Signed-out normal-build route smoke test | 71/71 PASS on final source, 390x844, no reported failures |
| Whitespace diff check | PASS |

The 484 regressions cover event deletion (51), auth mutation safety (57), story deletion (31), verification deletion (45), verification project recovery (64), remaining-work probes (26), verification recovery (53), deletion receipts (50), story journals (44) and local event recovery (63).

Browser evidence: `.tmp/local-cleanup-status-ui/results.json` and its screenshots. These use the actual component, status module and translations with isolated access/storage fixtures; they do not prove physical-device or authenticated production acceptance. No external requests or browser errors were observed in that matrix.

Final export directory: `tmp/local-cleanup-status-final`. Entry bundles: web `8d7a1a00c1a2bab5caea43ebd408fca3`, iOS `62655a8b408b528185d17634078a5f61`, Android `49310755b13520637ebee06633eb3e65`. Normal web `dist` was rebuilt with authentication required and demo/E2E access disabled. These are JavaScript exports, not signed native binaries.

During verification, an incorrect isolated deletion-receipt fixture was corrected. Inventory rewriting hit repeated filesystem errors; identical-output write avoidance resolved that failure and received targeted tests. Coverage then identified the missing Sorani busy label, which was translated and rechecked. No application security guard was relaxed.

## Boundaries And Remaining Work

- Existing durable deletion markers remain authoritative. The status store is in-memory and does not replace those journals.
- Total storage failure before a durable marker is saved, followed by process death, is not solved here. A permanently hung storage operation can leave checking pending until restart; the app remains usable.
- Unproven legacy records and malformed markers are preserved, not guessed away. Deliberate reconciliation and administrative recovery remain open.
- This notice only covers the three recovery journals. It does not claim that every cache, attachment, shared media file or server record has been erased.
- Next bounded review: deliberate handling of malformed recovery records and shared-media ownership/lifetime, without automatic deletion of uncertain data.
- The broader app/admin, authenticated staging, two-account privacy, payment/push, native and physical-test plans remain open. Sentry organization/project configuration still warns during export.

No backend/provider changes, real account deletion, commit, push, publication or store submission were performed.

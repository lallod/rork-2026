# Package 87: local message-list integrity and read feedback

Date: 2026-09-25. Focused local verification, not release acceptance.

## Confirmed defects and changes

- Local history accepted blank identities, blank display times and unsortable thread dates. These now fail validation before reads or writes proceed.
- Repeated message IDs were silently filtered. All repeated IDs within one stored thread are now treated as ambiguous, including identical copies; the original record is preserved without automatic repair.
- Appending an unrelated message removed hidden QA rows and unknown thread metadata. Display filtering now stays separate from persistence, and existing thread metadata is retained.
- Retrying a message already present in fallback history could reorder it and reset its read state. The stored order and read state are now retained.
- Local inbox failures appeared as an empty inbox. Inbox/chat now show translated read feedback with an accessible retry control, and do not present cached rows as a successful read after an error.
- Pull-to-refresh in local mode refreshed only requests. It now refreshes both conversations and requests.
- Local inbox times were derived from list position (`now`, `2h`, etc.). They now use the last saved message's display time. Outgoing `me` messages no longer increase unread counts.
- Chat read errors preserve the composer text and hide the start-conversation introduction. Existing live read failures also get retry feedback; this does not validate live rows.

## Verification

- 69 new actual-source cases in `scripts/message-list-validation-check.cjs`.
- 669 selected regressions: local chat storage 28; request storage 70; local restart 32; account-bound history 86; local draft recovery 46; legacy recovery 37; story reply recovery 36; outbox/draft recovery 36; read receipts 57; foreground 57; send foreground 46; account-bound inbox 138.
- Total: 738 focused checks passed. Storage and screen-expression tests use injected local storage and do not contact production.
- 15 final-source browser scenario runs passed: two new history scenarios plus three request-storage regressions at English 390x844, English 360x800 and Sorani 360x800.
- Browser cases cover malformed/duplicate records, unchanged stored bytes, retry after deliberate fixture restoration, retained composer text, actual inbox time, minimum 44px retry targets, no horizontal document overflow and no page errors.
- Screenshot evidence: `rork-2026-main/expo/.tmp/message-list-validation/{en-390x844,en-360x800,ckb-360x800}/`. Narrow Sorani inbox and chat error screens were visually inspected.
- TypeScript, touched-file ESLint, implementation integrity, script integrity (348 scripts / 10 packages), runner regression tests and JavaScript syntax checks passed.
- Sorani checks: 3196 active user-visible sources, zero missing; dynamic coverage, active review and 12 font checks passed. These are catalog coverage checks, not human linguistic certification.
- Unsigned diagnostic JavaScript exports passed for web, iOS and Android in `tmp/message-list-validation-final`. Inspected entry bundles contain the new feedback controls and no mock API URL or test-access storage marker: web `9fbfd93e0ed2a1246df527f0a34c4fed`, iOS `1ad0ab6dda776f9619674927a6e72b2f`, Android `f283a32bd6b16606947b93dea4c1575e`. These are not signed binaries or native device acceptance. The existing missing Sentry organization/project warning remains.
- The normal authentication-required preview was restarted at `http://localhost:8098/welcome` with demo/e2e disabled. Browser verification returned HTTP 200, a rendered welcome page, working sign-in navigation and no page errors; `.tmp/package-87-preview.png` records the welcome view.
- Two tooling checks initially hit sandbox permissions (directory enumeration / child-process start); the authorized reruns passed. An attempted aggregate child-process test command executed no checks and is not included in the totals; the explicit subsequent script runs provide the evidence above.

The browser fixture `expo/dist` is test-only (demo/e2e access and a local mock API). Do not deploy it. Nothing was published, pushed or changed in the backend.

## Remaining work

1. Strict raw-row and duplicate validation for Supabase, AI and alternative API history, before lossy mapping or media enrichment. Account binding from earlier packages is not a substitute for row validation.
2. Older-message pagination: ordinary/AI history currently requests at most 200 rows; recipient lookup examines at most 80 owner memberships. The chat does not yet offer loading older messages. Resolve stable cursors, equal timestamps, concurrent inserts, read receipts and transport capability differences without claiming truncated results are complete.
3. Local inbox cache handoff: manual refresh now works, but local send/recovery paths do not consistently invalidate the local conversation list; one recovery path invalidates the live key instead. Verify in-app return navigation, not just full-page reloads.
4. Deliberate recovery/export of malformed or duplicate local threads. No automatic deduplication, deletion or migration was introduced. Strict validation intentionally blocks the shared record when any stored thread is malformed.
5. Local storage project isolation, account deletion/retention and coordination between separate app runtimes. Local timestamps are legacy display strings, not reconstructable message dates.
6. Previously recorded server acknowledgement/idempotency gaps, staging verification, native process/OS behavior, physical devices and the rest of the app/admin plan remain open.

No claim of complete messaging, full master scan, signed native build, exactly-once delivery or physical acceptance is made.

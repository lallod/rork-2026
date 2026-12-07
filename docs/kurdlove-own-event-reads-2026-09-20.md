# KurdLove: account-bound own-event reads, package 31

Date: 2026-09-20 (Europe/Oslo). Status: locally verified. No publication or whole-app acceptance.

## Finding And Fix

`fetchLiveOwnEvents(userId)` ignored its argument and resolved the current user later. The existing isolated regression test even expected caller B to receive owner A's events. It now requires the initiating identity to match, before any event request.

- The own-event reader uses `withPublicationAccount` and its fixed-token client throughout the read, attendance summaries, organizer records, cover assets, avatars, feature flag and private-media resolver or legacy signing. Account departure, including departure and return, invalidates the result and disposes the listener.
- Optional account context is threaded through the existing media helpers. Existing callers without that context keep their current global-client behavior. Scoped feature checks do not share a pending request or cached flag with another account; v2 photo resolution is retained, not replaced by direct storage access.
- Own event rows require the expected organizer, undeleted state, unique valid IDs, valid dates/titles and known moderation status. Malformed/missing results do not become a successful empty list. An actual empty array remains valid. Equal-date ordering has an ID tie-breaker and the existing 100-event limit remains.
- Scoped enrichment rejects foreign/duplicate organizer, cover and summary identifiers, missing summaries, invalid counts and inconsistent going status. Avatar rows must belong to requested organizers. This is not a complete media-payload or URL-security audit.
- Database moderation values `rejected` and `deleted` now map to the existing nonpublic `hidden` UI state instead of the previous default `published`. A separate rejected label is not introduced. Existing owner-keyed query caching on My Events is retained.
- The static contract test and the former identity-substitution test now assert the corrected owner-bound contract.

## Verification

- **90/90 isolated actual-source checks PASS**: both media pipelines, every request boundary with account departure/return, errors, wrong/signed-out owner, malformed rows/enrichment/counts, moderation states, no writes, listener disposal, flag-cache separation and local HTTP signing compatibility.
- The tests execute the actual account helpers, own-event reader, avatar function, feature flag, profile-media resolver and signing helpers against an in-memory instrumented client. They are not PostgreSQL/RLS, real private-media, native or authenticated staging tests.
- Final TypeScript/lint PASS in the full master scan. **103/103 default local master stages PASS**, 34 other stages unrun; completed `2026-09-19T23:02:59.46Z`, `completed: true`, `testSimulation: false`. Evidence: `tmp/master-scan/2026-09-19T22-56-19-634Z-3a730fbf/results.json`.
- Normal web export PASS with authentication required and demo/E2E access disabled. Both the seven default signed-out routes and the expanded **71/71 signed-out route check PASS**, with zero route failures. The route harness rebuilt after the final compatibility adjustment, so only the final entry below is the candidate. Signed-out route gates are not authenticated acceptance of those screens.
- The media contract check was repeated after the last compatibility adjustment and passed. The artifact pattern scan was repeated after the final export and passed on eight text files, including two JavaScript bundles. Known secret values checked: zero. Native binaries, Git history, image/font metadata, runtime injection, obfuscation, endpoint data flow and credential validity are not covered; 34 PNG, one ICO and six TTF files are excluded.
- No TSX layout or interaction changes in this package; no new authenticated visual acceptance is claimed.

## Remaining Work

1. Ordinary public event lists, detail reads and enrichment still use global clients. Bind those to the initiating account, then migrate their cache keys and all consumers (events, search, chat event sharing, report, detail and invalidations). Do not treat this own-event package as fixing all readers.
2. Live RSVP UI still shows premature confirmation, and needs immediate locks, account/target-bound callbacks, retained retry intent and separation of successful writes from failed cache refreshes.
3. Own-event deletion and pending confirmation callbacks remain a separate mutation/lifecycle review. Current-user loading, legacy HTTP, AI activity hydration, list pagination beyond the existing cap, capacity/date/visibility semantics and durable recovery remain open.
4. Review v2 response shape, photo access fallbacks, signing retries across independent runtimes and other unscoped media consumers separately. No authorization policy was changed.
5. Staging, real iPhone/Android tests, remaining design work and human Sorani review are still required before release acceptance.

No backend/SQL/RLS/RPC, provider/admin/auth settings, real user records, commit/push, deployment or native build order changed. The existing single administrator and MFA are untouched.

## Evidence

Master scan timestamps use UTC, so this September 20 local run has September 19 in its directory name. No Git commit was made: HEAD remains `69f658380854e2dad909d1345e044c22c5ed9fb8`. Backend paths `supabase` and `apps/web/app/api` have no changes.

Final normal entry: `entry-24a1854f554cfc253bbac0d01997979b.js`, 8,196,221 bytes, SHA256 `9D5875B8C2E091E04C2DF4E10D8FAF0F765C82B47244C02EFF47F9576F831234`.

All ten source hashes below were rechecked unchanged. Scoped diff whitespace checks pass. Existing dev server 8098 (PID 18836) returns HTTP 200; temporary test ports 8094/8095 are closed. Preexisting unrelated edits were preserved.

| Source (root-relative) | SHA256 |
| --- | --- |
| `rork-2026-main/expo/lib/api/events.ts` | `4DFE748ABF68E25948701637C8A4F4F7ABF2D91F945E6D3088D2449E4DED4AF5` |
| `rork-2026-main/expo/lib/api/profiles.ts` | `22DFC0C32F03C835E4F47E3BB9785FB46FFB7D5CE35ACD3FCCE2B99B09B16E79` |
| `rork-2026-main/expo/lib/media/mediaPipelineFlags.ts` | `B068940B980BC722F2C6B483B4CCF98EB2C76D292CFE1A04E8AEEC8F7C2D06D1` |
| `rork-2026-main/expo/lib/supabase/mediaUrls.ts` | `1539FC51AAA0CB6B1861AEEA7DABC1BD894DC95CD3D4B966CF0487855032C575` |
| `rork-2026-main/expo/lib/supabase/profilePhotoMedia.ts` | `0E4028A4DDB7B790D7C1C2D8178CF07D7F790897F6C00A0604DEFD86AE379FCE` |
| `scripts/own-event-reads-check.cjs` | `32828188C9658CFEB5FF3ED57BBE797A64AF968744315094C3C80D207B9FA856` |
| `scripts/community-client-behavior-check.cjs` | `EBFD03323047EE00A5136B9AD85AAA84EE6377C1B94012D35EBFFE6B864F8DFE` |
| `scripts/supabase-live-surface-check.cjs` | `C765B875F8892DDDE110F2AA53A111D941B3345765BA8F6B2EA6F4E47B931A06` |
| `scripts/master-scan-runner.cjs` | `7FF692D937A758FF880FB6CE11320C695602040645326C2288077680427AFC22` |
| `package.json` | `3926F1041BB71346A10B285A8CEB751A4C1F0D69F08A2CCEAEDCBFAAB2A8EDF6` |

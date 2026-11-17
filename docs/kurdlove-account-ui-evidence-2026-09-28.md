# A05: visible account lifecycle against staging

Date: 2026-09-28. Scope: the previously uncovered rendered account actions in the locked `PLAN.md`.
This is evidence, not a new work plan or physical-device acceptance.

## Result

- Chromium: 31/31 checks PASS, 390x844 touch/mobile context.
- WebKit: 31/31 checks PASS, same viewport. This is Playwright WebKit on Windows, not iOS Safari or an installed iPhone app.
- Both ran the actual Expo web export, ordinary email/password login and real staging services. No mocked API responses, injected auth session, demo identity or E2E-auth bypass.
- One reproduced product defect fixed: a plain PostgREST cooldown error was not an `Error` instance, so the settings screen discarded its 15-minute wait message. The API now normalizes only the exact known cooldown to a safe localized message. Unknown server details remain hidden.
- Added EN/Sorani coverage for that message. The coverage check also found one already-existing untranslated saved-event lock error; that single catalog entry is now covered, without changing event behavior.

## Observed Journeys

| Action | Rendered evidence and independent afterread |
| --- | --- |
| Start Over, cancel | Confirmation explains scope; cancel preserves the saved biography in the editor. |
| Start Over, confirm | Photos/bios in the editable draft clear; server profile including name/birthday/gender stays unchanged. No profile/photo mutation is allowed. Reload restores the saved biography. No new replacement profile was submitted. |
| Pause, cancel | Profile remains active and visible to the separate ordinary observer. |
| Pause, confirm | App displays deactivation and a Reactivate action. Own profile visibility is `none`; observer reads no profile. |
| Reactivate | App reports reactivation; independent observer can read the profile again. |
| Export | Actual browser download parses as JSON belonging to the test account and containing its own media metadata. It excludes the observer and internal role. Download removed after inspection. |
| Repeated export | Real backend cooldown reaches the UI as the 15-minute explanation. Sorani is selected through the real settings UI, saved in staging, and the same cooldown is shown translated in RTL. |
| Delete, cancel | Browser confirmation explains immediate revocation and possible retained records. Cancellation leaves the account active and creates no deletion request. |
| Delete, confirm | Actual deployed self-service function closes/hides the profile and queues deletion. DB afterread sees zero Auth sessions. Local Supabase session is absent, welcome renders and protected editor cannot reopen. |
| Local cleanup | Normal completed cleanup leaves no pending notice. This does not claim removal of every possible legacy/corrupt/native draft. Existing isolated failure/retry/account-switch evidence is reused below. |

Both engines reported no uncaught page errors, denied requests or horizontal document overflow in the eight captured states.
Expected HTTP failures were the two deliberate cooldown requests (400) and local logout after the server had already revoked the session (403). These are not presented as zero HTTP errors.

## Boundaries And Reused Evidence

- [Existing local cleanup/status evidence](kurdlove-local-cleanup-status-2026-09-21.md): real component/status module with isolated failures, delayed cleanup, retry, account switching, EN/Sorani and light/dark matrices. Not rerun as a new implementation.
- [Backend lifecycle evidence](kurdlove-account-lifecycle-evidence-2026-09-28.md): export schema/audit/cooldown, pause media preservation, push disabling and rejected refresh token.
- [Permanent deletion worker evidence](kurdlove-account-deletion-worker-evidence-2026-09-28.md): actual worker source against bounded staging services, including storage variants and independent counts before fixture teardown.
- No general deployed deletion worker, cron, retention rule, admin account, policy, production dataset, backend code or schema changed here. No publication, commit or push.
- Native keyboards/system dialogs, file sharing, actual device storage and backup/process boundaries remain in T/H tasks. This closes the named web UI evidence gap, not M1 or all of A05.
- The six retention rules still require H01. Deployed worker identity/schedule evidence stays in A06/C05.

## Safety And Fixtures

The existing target guard pins `jajzwkfwuoxkvisvznet`; DB uses verified TLS. Fixture creation needs explicit write/cleanup flags.
Each run creates two ordinary accounts with unique run metadata. Backend setup creates only their test data and three tiny image objects.
Browser writes are restricted to the fixture's login, visibility, language, own export/deletion and logout. Signed photo reads allow only exact fixture paths. Unknown routes, foreign subjects and service-role browser mutations are denied.
Credentials remain in memory; no passwords, tokens or private export payloads are retained in reports.

Nine runs are documented, including setup corrections and the reproduced product failure. All 18 temporary identities and their 27 image objects were cleaned up with independent zero-count checks. This teardown is not counted as permanent-worker acceptance. Legal/audit retention follows existing rules, not fabricated zero-retention claims.

Initial stops: sandbox browser launch denial; a missing single-photo signing allowlist entry; the real cooldown-message defect; language test setup that was overwritten by saved account preferences; and an absent `aria-disabled=false` attribute (enabled controls omit it). Final tests use actual language controls and semantic enabled assertions.
`agent-browser` was unavailable on PATH; the repository's installed Playwright ran both browser engines. The temporary loopback static server closed after each run.

## Verification And Artifacts

- [Chromium result](verification/account-ui-2026-09-28/chromium.json), run `110313fc-a0b5-4563-ab48-002bb192495c`.
- [WebKit result](verification/account-ui-2026-09-28/webkit.json), run `74f23a04-8519-42fe-81f0-cc9606c93567`.
- [All attempts, cleanup and source fingerprints](verification/account-ui-2026-09-28/attempts-and-sources.json).
- [Start Over confirmation](verification/account-ui-2026-09-28/chromium-start-over-confirmation.png), [paused profile](verification/account-ui-2026-09-28/chromium-profile-paused.png), [Sorani cooldown](verification/account-ui-2026-09-28/webkit-export-cooldown-ckb.png), [signed-out result](verification/account-ui-2026-09-28/webkit-deleted-signed-out.png). All eight states per engine are stored beside the JSON reports.
- Export session safety: 7/7 PASS, including two new error normalization/detail-exposure regressions.
- Probe target/network safety: 11/11 PASS.
- App TypeScript: PASS. Web export: PASS, with the previously known missing Sentry organization/project warning (C05).
- Active source/Sorani coverage: PASS, 3,315 identified user-visible sources, zero missing. Inventory artifacts were regenerated by the existing checker; this is not linguistic or physical-device acceptance.

Git baseline was `69f658380854e2dad909d1345e044c22c5ed9fb8` with existing uncommitted work preserved. Bundle hashes are in both browser results. The browser bundle predates only the unrelated saved-event error translation added after coverage verification; tested account-flow code is unchanged.

No further known local A05 implementation or named web UI proof remains. Continue with the existing A06 staging diff and missing-contract evidence, not another full app scan.

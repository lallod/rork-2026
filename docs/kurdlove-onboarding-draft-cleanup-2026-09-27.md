# KurdLove: Profile Setup Draft Cleanup

## Scope

Local client/storage changes only. No backend changes, migration, real account deletion, commit, push or publication. This completes explicit cleanup of current, account/project-bound onboarding drafts, not all release work.

## Completed

1. Privacy & Safety and Delete Account now contain a separate Profile setup draft section. Review is read-only; a second, explicit confirmation removes the reviewed draft. Cancel leaves it unchanged. The control is below the account information/actions so deleting a draft is not confused with deleting an account.
2. Cleanup leaves saved server profiles, photos, messages, other accounts and other projects untouched. A revision-only tombstone prevents cooperating stale editors from recreating the reviewed draft. Changes since review require a new confirmation.
3. Review/confirmation are account-, focus- and foreground-bound. Double taps are blocked; stalled storage has a bounded UI wait and visible retry feedback. Late results cannot restore an expired confirmation. Draft contents are not printed in the review.
4. Both existing Supabase and API account-deletion paths capture cleanup without modifying storage. Cleanup starts only after their existing deletion receipts validate, including when the initiating account has since departed. An accepted server deletion is not misreported as failed because device cleanup fails.
5. A minimal, project/account-bound deletion marker is persisted before erasure. Stale writes stop, including late native storage acknowledgements. Startup/foreground/manual recovery retries are integrated with the existing anonymous cleanup status. Missing/corrupt markers cannot authorize deletion; foreign-project markers are not opened.
6. Confirmed account deletion removes the canonical owned draft even if its payload is damaged. Unlinked legacy records and ambiguous addresses are preserved without reading their contents and keep cleanup pending. This authority does not extend to anonymous registration drafts or other accounts.
7. English and Sorani feedback, RTL layout, both themes and 48-point action targets are included. New internal errors are covered by the language catalog.

## Evidence

- 40 new source cases in `scripts/onboarding-draft-cleanup-check.cjs`. Actual storage code and extracted UI handlers cover read-only review, confirmation/cancel, conflicts, account departure, timeout, damaged records, scope isolation, marker verification, storage failures, restart, late writers, validated server receipts and bounded sign-out.
- The previous 45 onboarding draft cases also pass.
- [21 selected control groups](../tmp/master-scan/2026-09-27T14-41-29-253Z-5c50d0ce/results.json) and [eight follow-up groups](../tmp/master-scan/2026-09-27T14-43-29-938Z-cb33b403/results.json) pass: **27 distinct groups**, not the entire registered scan suite. The follow-up includes the final 40-case cleanup suite and deletion regressions for events, stories, verification, chat drafts and message queues.
- [Final mobile cleanup checks](../tmp/onboarding-cleanup-final-mobile-2026-09-27/results.json): five isolated WebKit/Chromium contexts, 320/390/393-point portrait and 844x390 landscape, English/Sorani and light/dark themes. Covers review, cancellation, a real second-tab conflict, verified clear, empty state, legacy preservation, startup retry after simulated removal failure, no horizontal overflow and no real remote writes.
- [Onboarding regression checks](../tmp/onboarding-cleanup-onboarding-regression-2026-09-27/results.json) use the same final build to recheck all four steps, restoration, autosave, corrupt preservation and cooperating-window conflicts.
- [Final normal web/iOS/Android exports](../tmp/onboarding-cleanup-final-export-2026-09-27/) use disabled demo/E2E flags. These are JS/Hermes exports, not signed native installations. The existing Sentry organization/project configuration warning remains open.
- Normal development preview on port 8100 returns HTTP 200 and its auth view renders. Temporary fixture servers and test browsers are closed after testing.

## Visual Review

- [Sorani confirmation at 320 points](../tmp/onboarding-cleanup-final-mobile-2026-09-27/chromium-320x568-ckb-kurdlove-confirmation.png).
- [Sorani confirmation in dark theme](../tmp/onboarding-cleanup-final-mobile-2026-09-27/webkit-390x844-ckb-midnight-confirmation.png).
- [English local cleanup retry](../tmp/onboarding-cleanup-final-mobile-2026-09-27/webkit-390x844-en-kurdlove-deletion-pending.png).

## Remaining Work

1. Current retention behavior is now documented in [device draft retention rules](kurdlove-device-draft-retention.md) and disclosed in settings. Encryption/backup protection and protocol-marker compaction remain open. There is no age-based automatic deletion; removing a local record is not a forensic secure erase of OS backups or browser storage.
2. [The next package](kurdlove-onboarding-draft-repair-2026-09-27.md) adds explicit damaged-copy disposal for canonical account/project-owned onboarding records, with a fresh reset identity. [Registration cleanup](kurdlove-registration-draft-cleanup-2026-09-27.md) handles anonymous project-bound copies separately. Legacy and contradictory/future-format records still require separate handling. No automatic migration or erasure of unproven identity, photos or consent data.
3. Staging tests with disposable accounts must exercise genuine signup, profile/photo persistence, deletion receipts, server authorization and cleanup failures. Local fixtures are not proof that those real endpoints or external providers work.
4. Physical iOS/Android tests remain for process death, native storage failures, app backgrounding, large system text, screen readers and keyboard/safe-area behavior.
5. Continue the broader three-part app/admin plan. Legal/operator configuration, payment/push/provider setup, monitoring and release approval remain open. Nothing in this package means the whole app is ready to publish.

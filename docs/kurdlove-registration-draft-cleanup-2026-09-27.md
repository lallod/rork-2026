# KurdLove: Registration Draft Cleanup

## Scope

Local client/storage changes only. No backend changes, real registrations, real account deletion, migrations, commit, push or publication. This completes explicit disposal of current project-bound registration drafts after storage failure, not all legacy-data recovery or release work.

## Completed

1. Registration storage warnings now offer read-only review followed by a separate delete confirmation. Damaged data is never displayed or restored. Valid drafts expose only a validated saved timestamp, not identity, email or consent fields.
2. Registration drafts exist before login. Cleanup is explicitly a current-app/current-device action, not authority derived from a later signed-in account. It is unavailable during auth/recovery work or while session restoration is unresolved. Screen, auth-mode and foreground departure invalidate the review; cancel and duplicate taps are handled.
3. A successful confirmation clears only the exact reviewed canonical project record. Newer writes, foreign projects, contradictory account metadata, unsupported versions and oversized records are refused. Legacy and noncanonical keys remain untouched and unopened.
4. Damaged-copy removal writes a fresh reset UUID with an empty revision record. Fresh sessions preserve that identity, while cooperating old sessions cannot overwrite it or revive a previous draft.
5. Current form entries and consent choices remain on screen after cleanup. Accounts and previously issued email-confirmation links are not changed. The failed editor stays unsaved with a clear notice; a freshly opened registration session can save normally. No new automatic expiry is introduced.
6. A reproduced false-warning case is fixed: successful sign-in after explicit disposal can acknowledge a verified empty reset marker without rewriting it. A missing/unproven marker or newer nonempty draft still reports cleanup uncertainty. This does not restore write access to the failed session or convert successful auth into failure.
7. English/Sorani labels, both themes and wrapping 48-point actions are covered. Visual review found an icon shrinking beside enlarged Sorani text; icons now retain their full 18-point size.

## Verification

- 45 new actual-source cases in `scripts/registration-draft-cleanup-check.cjs` pass, alongside the existing 27 registration-draft cases. Coverage includes malformed/current/foreign/future records, no raw-content exposure, read-only review, cancellation, single-use confirmation, snapshot conflict, separate web runtimes, fresh reset identity, storage/crypto failure, bounded waits and actual auth-completion handling after disposal.
- [23 selected final-source scan groups](../tmp/master-scan/2026-09-27T15-30-40-778Z-2bc022e1/results.json) pass, including TypeScript/lint, translations, routes/buttons/configuration, secret-policy checks, auth/provider/recovery contracts and previous onboarding-draft regressions. **202 other registered groups were not run**; this is not a whole-app launch approval.
- [Six final cleanup browser contexts](../tmp/registration-cleanup-polished-mobile-2026-09-27/results.json) pass: WebKit/Chromium, English/Sorani, both themes, 320/390/393-point portrait, 844x390 landscape and 150% Sorani browser text. They verify cancel/confirm, unchanged current name/consent, expired confirmation after mode changes, absence in password recovery, fresh-session autosave, real second-tab conflicts, 48-point targets, 18-point icons, no horizontal overflow and 42 settings-document openings.
- [16 final auth-regression contexts](../tmp/registration-cleanup-polished-auth-2026-09-27/results.json) pass on the same build: all registration steps, birthday, deliberately rejected signup/login/recovery/consent, document links, both languages/themes and large browser text. Together, **22 final-build browser contexts** pass.
- Remote actions are intercepted in isolated fixtures; there are no real registrations, deletion requests or provider mutations. This is not proof of successful live signup or native accessibility/storage acceptance.
- [Normal web/iOS/Android exports](../tmp/registration-cleanup-polished-export-2026-09-27/) pass with demo/E2E flags disabled. These are JavaScript/Hermes exports, not signed native installs. The existing Sentry organization/project configuration warning remains open.
- The ordinary preview at `http://127.0.0.1:8100/auth?mode=register` opens with unchecked consents and a disabled next action until required consent. The preview server stays available; temporary browsers/fixture servers are closed.

## Visual Evidence

- Before: [storage warning without a repair action](../tmp/registration-draft-final-mobile-2026-09-27/webkit-390x844-en-kurdlove-corrupt-draft.png).
- After: [English explicit damaged-copy confirmation](../tmp/registration-cleanup-polished-mobile-2026-09-27/webkit-390x844-en-kurdlove-damaged-review.png).
- [Sorani confirmation, 320 points](../tmp/registration-cleanup-polished-mobile-2026-09-27/chromium-320x568-ckb-kurdlove-damaged-review.png).
- [Large Sorani text with preserved icon size](../tmp/registration-cleanup-polished-mobile-2026-09-27/chromium-320x568-ckb-midnight-large-damaged-review.png).
- [Landscape confirmation](../tmp/registration-cleanup-polished-mobile-2026-09-27/webkit-844x390-ckb-kurdlove-damaged-review.png).

## Boundaries

- This flow discards a copy; it cannot recover damaged content. An unknown project or account is not inferred from an email, display name or active login.
- The action is beside a storage warning, not a new general-purpose device wipe or account-deletion control. Account-deletion receipts still do not authorize deletion of anonymous registration drafts.
- Current web runtimes coordinate through browser locks and exact-value comparisons. Native writes remain serialized within their runtime. Once an OS write has already been issued, navigation cannot physically retract it; late results do not reactivate a confirmation or overwrite current form values.
- AsyncStorage remains unencrypted at the application layer. Removal is not forensic secure erasure of storage remnants or backups. [Retention/protection rules](kurdlove-device-draft-retention.md) remain separate from legal policy.

## Remaining

1. Establish an explicit, evidence-based recovery/discard path for unlinked legacy data and unsupported formats. Preserve unknown ownership/project data until that authority is clear.
2. Application-layer storage protection, backup behavior and safe revision/deletion-marker retention or compaction.
3. Real staging signup, pending email verification, sign-in and provider failures. Isolated browser fixtures are not proof that those external services work.
4. Physical iOS/Android restart/process death, storage pressure, keyboard/password-manager behavior, large system text and screen readers.
5. Broader app/admin, legal/operator, monitoring and integration gates in the [three-part execution plan](../PLAN.md#execution).

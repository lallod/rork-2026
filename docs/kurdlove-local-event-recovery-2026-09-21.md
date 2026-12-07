# Package 39: submitted local event recovery

Date: September 21, 2026. Local app changes only. No backend, real-user data, provider/admin settings, commit/push or publication changes.

## Implementation

- Before attempting local event creation, persist the exact submitted event, publication ID and original date/time inputs. Recovery is separated by project origin and owner. One pending record is allowed per scope; a different draft cannot silently overwrite it.
- On opening Create Event in local mode, read the journal before presenting a new form. A saved submission requires explicit Continue or Discard. Continuing restores the locked submitted snapshot; checking it only reads the original event ID. No automatic event creation occurs during recovery.
- Confirmed absence clears the submitted journal and enables a separately requested, editable resubmission with the same mounted-form ID. Confirmation of the existing exact event clears the journal and opens that event. A failed cleanup keeps the pending form locked.
- Discard requires confirmation and removes only the saved submission, not any already-created event. Stale confirmation callbacks after leaving or resuming cannot clear another state.
- Strict bounded schema validation (32 KiB metadata, separately bounded inline image), exact-owner checks, a per-scope runtime queue and exact-byte reconciliation after lost write acknowledgements preserve invalid or conflicting data. Corrupt records show a retry state instead of opening an empty form or resetting storage. Picker-provided inline JPEG/PNG/WebP data is retained up to the existing 5 MiB client image limit, rather than incorrectly treating its data URL as a short remote URL.
- On iOS/Android the journal uses Expo AES authenticated encryption and a device-bound SecureStore key. Project/owner identity is authenticated additional data. Native encryption/key failures do not fall back to plaintext. Web uses origin-scoped AsyncStorage without an encryption claim.
- The compact recovery screen has scrollable content, 48-point minimum controls, explicit disabled accessibility states, Sorani labels, a mirrored RTL back arrow and existing light/dark themes. Back remains available during a pending read; late results after leaving are ignored. Controls stay locked during confirmed discard. User-supplied event titles are not translated.
- The translation inventory now distinguishes strict comparisons against internal UI phases from rendered text. A regression assertion protects the visible recovery action labels.

## Focused Verification

- `node scripts/local-event-recovery-check.cjs`: **63/63 PASS**. Actual journal/store code with simulated module reload, separate owner/project scopes, malformed/oversized data, failed reads/writes, lost acknowledgements, missing/tampered keys or ciphertext, cleanup failures, queue recovery and form callbacks. Three 1 MiB inline-image cases cover web/iOS/Android branches; malformed and over-5-MiB inline data are rejected before writing. This validates encoding/bounds, not image decoder safety. Native crypto tests execute Node AES-GCM behind an Expo-shaped adapter, not the native SDK.
- `node scripts/local-event-recovery-visual-check.cjs`: **15/15 PASS**. Actual Create Event screen, recovery gate, web journal and event store with isolated storage/account/navigation/media providers. Eight English/Sorani, light/dark, 320/390px combinations plus absent-write resubmission, discard preservation, stale confirmation, corrupt-record recovery, a short 320px-high viewport, disabled cleanup controls and back/late-read cases. Remount simulates restarting the screen; this is not actual OS process termination.
- The browser matrix confirms no event resubmission on remount or Continue, restored locked fields, the original publication ID, no horizontal page overflow, minimum action sizes and no page errors/network requests. Screenshots: `.tmp/local-event-recovery/*-choice.png`; 320px Sorani dark and 390px English light were visually inspected.
- Previous local publication regressions: **28/28 isolated** and **8/8 focused browser combinations PASS** after integrating recovery.
- `pnpm rork:check`: TypeScript and lint PASS. `pnpm i18n:check`: PASS, zero missing classified active-user texts. An initial fixture run lacked the standard URL constructor; fixing the test environment produced the passing results. An initial translation run incorrectly classified `phase === "choice"` as visible text; the AST classification and its regression check were corrected before the passing run.
- Registered root command: `active-app:local-event-recovery-check`; master stage: `local_event_recovery`.
- A preliminary full scan found three missing explicit disabled accessibility states and was stopped before completion. Those controls were corrected. Review also corrected Back being blocked by a pending read and short-URL limits incorrectly rejecting inline picker images. The expanded browser test waits for the React DOM commit before asserting disabled state. An earlier normal build passed 71 routes; intermediate rebuilds were stopped to include these final changes. Interrupted runs are not final evidence. Final artifact, route and master results are recorded below when complete.

## Remaining Boundaries

1. This is **submitted local event recovery only**. Unsent typing, changed drafts after confirmed absence, live event creation and other composers do not gain durable autosave here. A fresh new screen after a confirmed-absence unlock does not retain its unsubmitted edits or mounted retry ID.
2. Cover references are retained verbatim, including the image bytes when the picker supplies a supported inline data URL. The journal does not copy temporary native files, persist browser blobs or download remote images. Those references can expire. Durable selected-photo handling and an explicit reselection path are next, together with bounded journal retention and local account-deletion cleanup. Large-record limits in actual native storage still require device testing.
3. The journal has no automatic deletion TTL; it persists until confirmation, confirmed absence or explicit discard. Ordinary logout does not delete it. Native key cleanup is best-effort after the ciphertext is removed; a retained device key can be reused. Expiry, account deletion/restart semantics, backup and reinstall behavior still need their own lifecycle contract and native acceptance.
4. The pre-existing published local-event store remains plaintext; encrypting this journal does not encrypt every local app datum. Web journal content, including any inline cover image, is also plaintext browser storage. No session tokens are added to the recovery record.
5. Serialization applies within one JS runtime. Independent tabs/processes and storage-wide transactions are not guaranteed. Malformed or keyless records are preserved and block new local submissions in that scope; a user-facing destructive reset/export path is not implemented.
6. Isolated tests and signed-out route checks are not authenticated staging, provider, native encryption, physical iPhone/Android or store acceptance. Live server authorization/idempotency and all other open plan items remain unchanged.

## Final Evidence

Fresh normal Expo web export with authentication required and demo/E2E access disabled: **71/71 signed-out routes PASS** on final app source.

Final local master scan: **111/111 PASS**, `testSimulation: false`; 34 other stages unrun by the runner. Evidence: `tmp/master-scan/2026-09-20T22-21-03-461Z-a4f8aba5/results.json`, completed `2026-09-20T22:27:57.782Z`. The interrupted preliminary scan is not reused as final evidence. Focused browser checks were executed separately, including a final rerun with both bundled Sorani font faces loaded in the harness.

Artifact secret checks cover raw and decoded text across two JavaScript bundles, with zero supplied known-secret comparison values. They do not certify native binaries, history, image/font metadata, runtime injection, arbitrary obfuscation, endpoint data flow or credential validity. No deployment occurred.

Normal main bundle: `entry-79f33bafe9bc81e213ef96dd7db04133.js`, 8225389 bytes, SHA256 `1EAF70443C38F7CA307799206F78708B8386F279EE604B42570349571600F13E`.

| File | SHA256 |
| --- | --- |
| `rork-2026-main/expo/lib/events/localEventRecovery.ts` | `69C233234AAA545744218CD11298442C3D092C4E9EE4EC5634C72E29C6D95FEA` |
| `rork-2026-main/expo/components/LocalEventRecoveryGate.tsx` | `BD4C68256259962FCE09E692C7CC0A2A9114CE8C16ED1488010196D8EFE46DBA` |
| `rork-2026-main/expo/app/create-event.tsx` | `210EAF426046859D14E4590373D5159715CB86154EA817AE383FF876547DF6D6` |
| `scripts/local-event-recovery-check.cjs` | `10DDB94DC3835197D5A25B2A529A9D24CA1664984532B2E0B16BA429D7EAAB90` |
| `scripts/local-event-recovery-visual-check.cjs` | `0AECF0B31C79C2A8BAEB88053A78A2EEA91D67621FAE62E79F5F676AE8286457` |

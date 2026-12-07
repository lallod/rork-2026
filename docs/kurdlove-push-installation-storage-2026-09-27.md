# Native Push Installation Storage

Date: 27 September 2026. Scope: the active Expo app's native push identity, migration and registration/removal bookkeeping, with isolated source tests.

Status: the defects below are fixed and locally verified. This is not complete push acceptance. No backend, admin, real account, provider configuration, deployment, commit or push changes were made.

Follow-up: [push environment/account isolation](kurdlove-push-environment-scope-2026-09-27.md) addresses new metadata scoping and alternative-API device-mutation account pinning listed as open below. Legacy recovery, provider-specific presentation/navigation/resume and physical acceptance remain open. That delivery has separate evidence; the results below describe this historical step.

## Reproduced Defects

The initial eight regression cases failed against the previous source, covering four conditions on both iOS and Android:

- An arbitrary nonempty stored installation ID could be sent to the server.
- A secure write that silently failed could still lead to successful remote registration.
- Unavailable secure storage did not prevent allocating a new installation identity.
- A silently failed removal-journal write could still allow remote removal and apparent completion.

Further tests cover interrupted migration, conflicting records, lost acknowledgements, account changes, silent state/deletion failures and local-only actions overwriting real removal intent.

## Implementation

### Installation Identity

- New native records use `kurdlove.push.installation.v2` for both the storage key and keychain service, with `WHEN_UNLOCKED_THIS_DEVICE_ONLY` passed consistently to reads and writes.
- A bounded, canonical version-2 record must contain exactly a valid UUIDv4 identity. Malformed, unsupported or contradictory copies are preserved and block registration rather than being silently replaced.
- Native secure-storage availability is checked before allocating an ID. There is no plaintext fallback.
- The legacy app/device UUID is copied unchanged to the new service, read back, and compared with the original legacy snapshot before the old copy is removed. Both deletion and the remaining new copy are verified. An interrupted upgrade resumes with the same identity.
- Only an in-flight operation is shared. Later operations re-read storage rather than trusting a permanently fulfilled cached promise.

The separate service is intentional: the installed `expo-secure-store/ios/SecureStoreModule.swift` implementation sets accessibility when adding a key, but its existing-item update only changes `kSecValueData`. Rewriting the old key with new options would not establish the requested policy for an existing iOS item.

The selected accessibility is device-bound and available while unlocked. iOS Keychain data can survive reinstall, so this is not a promise of a new identity after every installation. These are policy expectations, not tested physical behavior. [Expo SecureStore documentation](https://docs.expo.dev/versions/latest/sdk/securestore/).

The installation ID is app/device-wide, not a login credential or proof of account ownership. Keeping the existing UUID avoids losing the link to an already registered remote installation. This migration must not be reused to justify importing older unbound authentication credentials.

### Registration and Removal

- A remote disable is preceded by a validated, read-back-verified removal journal. A different or malformed existing journal cannot be overwritten.
- Completion verifies the saved disabled state before clearing the same journal. Failed writes or deletion acknowledgements remain errors, with existing retry evidence preserved where still present.
- Successful re-enable only clears the unchanged journal it originally observed. A newer or conflicting journal is retained.
- Local-only disable no longer clears a real pending removal journal.
- Registration writes and explicit registration-state deletion are read back. Silent storage failures cannot be reported as successful local persistence.
- Existing operation ordering and account/version guards are retained, including a final account check after delayed storage completion.

No server action is undone merely because subsequent local persistence fails. For example, the server may have registered a device even though the local result reports an error. A missing acknowledgement is not proof that the remote operation did not happen.

## Evidence

Final selected scan: `tmp/master-scan/2026-09-27T17-51-45-421Z-c9151fe4/results.json`.

| Check | Result |
| --- | --- |
| New installation/migration/storage cases | 92/92 PASS, 46 per native platform branch |
| Existing push registration/account/action cases | 55/55 PASS |
| Existing notification boundary and read-state cases | 39/39 and 16/16 PASS |
| Selected scan groups | 27/27 PASS; 200 other registered groups not run in this selection |
| TypeScript and lint | No errors; two pre-existing effect-cleanup warnings remain |
| API credential storage and session regressions | 196/196 and 18/18 PASS |
| Auth/settings/draft, source/config/routes/runtime/network/secrets and language checks | PASS in the final selected scan |
| Normal web/iOS/Android exports | PASS; `tmp/push-installation-final-export-2026-09-27/metadata.json` |

Final bundle identities:

- Web: `entry-4a44d6fc959f2d070e5c9945c6928477.js`.
- iOS: `entry-23df082b89d205aa43cdb5150a1fa473.hbc`.
- Android: `entry-6af32f0dd68bd272ec103b97a9c09c32.hbc`.

The new suite is included in the existing `push_contract` scan group. Tests execute actual app source with isolated storage, injected failures, fresh module instances and fabricated account/provider responses. They do not access real Keychain/Keystore or send a real notification. Exports use normal configuration with demo/E2E authentication disabled; they are not signed installable binaries. No UI changes or new screenshots are claimed.

Existing Sentry organization/project configuration warnings remain. Lint warnings concern effect cleanup in `OnboardingDraftCleanup.tsx` and `RegistrationDraftCleanup.tsx`; these components were not changed by this delivery.

## Remaining Work

1. Bind push registration/removal metadata to provider/backend, EAS project and live/local mode. Current metadata keys contain only the user ID; local/live registration state is not yet separated. Preserve unproven legacy entries rather than assigning them a guessed origin.
2. Bind alternative-API registration/removal to the initiating account and captured credential. The Supabase branch already checks the expected account and pins its request credential; the alternative branch currently uses the generic API client without the same expected-user proof.
3. Define explicit recovery for corrupt/conflicting push identity or journal records. This patch stops and preserves them; it does not add a reset screen or establish ownership of unknown records.
4. Verify actual provider delivery, permission revocation, foreground/background, restart, lock/unlock, reinstall and device transfer on identifiable native builds. Expo Go or Hermes export alone does not complete those checks.
5. Continue the storage plan: explicit iOS backup exclusion for private event covers, versioned authenticated encryption of proven registration/profile drafts, then other sensitive stores with their own ownership and migration controls.
6. Review the two existing effect-cleanup warnings separately, preserving their intended cancellation behavior.

First-write failures cannot preserve uncommitted intent across process death; this implementation prevents remote disable until its journal is verified. Single-runtime queues and snapshot comparisons are not cross-process transactions or compare-and-swap. Existing backup copies are not erased. Web storage is unchanged. The [three-part execution plan](../PLAN.md#execution) and physical acceptance gates remain open.

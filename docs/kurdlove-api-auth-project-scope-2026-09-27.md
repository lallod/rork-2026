# API Credential Project Isolation

Date: 27 September 2026. Scope: the active Expo app's shared API credential adapter, its isolated tests and the local quality-check tooling.

Status: provider/backend binding and explicit native key accessibility are implemented and locally verified. No backend, admin, real account, deployment, commit or push changes were made. Native acceptance and the wider release plan remain open.

Follow-up: [native push installation storage](kurdlove-push-installation-storage-2026-09-27.md) addresses the installation-key policy, safe identity-preserving upgrade and interrupted push bookkeeping. Push metadata project/mode isolation and alternative-API account pinning remain open; the follow-up records its own evidence.

## Implementation

- The old global credential slot is replaced by a v2 namespace derived from SHA-256 of the version, provider, issuer and configured API destination. Tokens and native removal barriers share the same scope.
- API identities include normalized origin, scheme, port and base path. Supabase cache identities include the Supabase project and any API bridge destination. API and Supabase credentials cannot use each other's storage slots.
- The identity contains no credential or anonymous API key. Rotating a public Supabase key does not change the project identity, but missing required configuration fails closed.
- Invalid protocols, embedded credentials, query strings, fragments, unknown providers and oversized identities are refused. Existing API configuration precedence and the trailing `/api` convention are retained.
- Scope is captured when the module starts. An observed configuration change invalidates reads, writes, captured cleanup authority and requests until a fresh runtime starts. Delayed reads/writes and old-environment responses cannot report success for the new configuration.
- Native reads, writes and deletes consistently use the `kurdlove.api.auth.v2` keychain service and `WHEN_UNLOCKED_THIS_DEVICE_ONLY`. Native plaintext fallback remains disabled. Web uses scoped AsyncStorage; this change does not encrypt web storage.
- The earlier interrupted-logout protocol remains in place inside each new scope. A different project's logout does not read, clear or reassign this project's credential or removal barrier.

The selected iOS accessibility keeps credentials available only while unlocked and prevents their migration to another device through backup restoration. It does not guarantee removal on uninstall; Keychain items can survive reinstall. These are platform-policy expectations, not physical acceptance results. [Expo SecureStore documentation](https://docs.expo.dev/versions/latest/sdk/securestore/).

## Upgrade Behavior

1. The old `kurdlove.authToken` and `kurdlove.api.auth.removal.v1` slots are never read, copied, sent or removed by the new adapter. Their origin is unproven.
2. Existing alternative-API users must sign in again once. The new server-validated session is saved only in its own namespace.
3. Supabase's separate session store is unchanged. Its existing validated restore/login flow may populate the new cache without requiring a new login solely for this cache change.
4. Supabase can still cache its validated session when no API bridge is configured. An API request in that state remains unavailable rather than guessing a destination.
5. Old unbound bytes remain on the device. Ownership-aware cleanup is still required; this is not complete legacy credential erasure or protection against an older downgraded app reading its former slot.

## Additional Verification Fixes

The first expanded scan found two tooling errors, both retained in its report:

- Regenerating the Sorani coverage CSV failed with a filesystem write error. Generated catalog outputs now stage a complete replacement beside the destination and rename it into place. A failed replacement preserves the prior artifact and cleans up its own temporary file; an isolated regression covers this. No source translation is discarded.
- The notification-read test lacked the formatter dependency introduced by the earlier i18n work. Its translation-only fixture now declares that dependency and throws if unexpected formatting is attempted. The real formatter suite remains separate; the fixture does not pretend to verify native date formatting.

The corrected generator successfully regenerated the local coverage artifacts. The runtime translation module remained unchanged.

## Evidence

Final selected scan: `tmp/master-scan/2026-09-27T17-35-23-471Z-4a00afd9/results.json`.

| Check | Result |
| --- | --- |
| API credential storage, scope, restart and action cases | 196/196 PASS, including 98 new scope/configuration cases |
| Existing credential/session race cases | 18/18 PASS |
| Notification-read translation/storage/action cases | 16/16 PASS; also included in the push-contract group |
| Selected scan groups | 26/26 PASS; 201 other registered groups were not run in this selection |
| TypeScript, lint, source/config/routes/runtime/network/secrets | PASS in the final scan |
| Auth provider/session/mutation, Supabase storage/architecture, push contract, settings and draft regressions | PASS in the final scan |
| Sorani coverage and catalog generation checks | PASS in the final scan, zero missing texts within the scanned catalog |
| Normal web/iOS/Android exports | PASS; `tmp/api-auth-scope-final-export-2026-09-27/metadata.json` |

Final bundle identities:

- Web: `entry-4a44d6fc959f2d070e5c9945c6928477.js`.
- iOS: `entry-50214b1410159cbc9107177e872a0f4d.hbc`.
- Android: `entry-9ddcb779025067ae996ed7b0cc04f231.hbc`.

The earlier scan at `tmp/master-scan/2026-09-27T17-30-44-239Z-0d4d4315/results.json` had 24 passes and the two tooling errors described above. It is not the final acceptance record.

Storage tests execute actual client source against fabricated credentials, controlled storage/fetch failures and fresh module instances sharing isolated maps. They do not contact a real API or native Keychain/Keystore. Exports have demo mode and E2E authentication disabled. Existing Sentry organization/project configuration warnings remain. No new UI screenshots are claimed because this patch changes no screen layout.

## Remaining Boundaries

- SHA-256 names separate addresses; they do not authenticate mutable local storage, encrypt tokens by themselves or replace server JWT/authorization checks. Explicit caller-provided request headers and Supabase's own session validation remain separate contracts.
- Observed configuration drift is blocked. This does not claim protection against malicious runtime code changing configuration and storage or against independent old clients.
- Existing single-runtime write ordering and logout-recovery limits remain. There is no new cross-tab/native-process transaction or server-token revocation protocol.
- Secure-store failure, locked-device access, reinstall, process death and device transfer require identifiable native builds and physical checks. JavaScript/Hermes exports are not signed app binaries. Earlier backup plugin settings still require a new native binary.
- Private iOS event-cover files, encryption of sensitive drafts and cleanup of unproven legacy records are not solved by credential scoping.

## Next Work

1. Review `lib/notifications/pushNotifications.ts`: installation ID scope, explicit secure-store policy, interrupted registration/removal, account changes and reinstall/device-transfer behavior. Keep actual push delivery as a separate provider/native acceptance gate.
2. Add explicit iOS backup exclusion for durable private event covers, including existing files, replacement writes and honest failure recovery.
3. Introduce versioned authenticated encryption for current, proven registration/profile drafts with interrupted-migration tests. Extend protection store by store without bulk replacement of AsyncStorage.
4. Complete ownership-aware legacy cleanup, staging/provider tests and the physical acceptance gates in the [three-part plan](../PLAN.md#execution).

This closes the credential environment-binding/key-policy item, not the full storage or launch checklist.

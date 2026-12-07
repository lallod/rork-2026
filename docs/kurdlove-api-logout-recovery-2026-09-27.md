# Native API Logout Recovery

Date: 27 September 2026. Scope: the active Expo app's API credential adapter, its existing logout action and access-restoration callback.

Follow-up: [API credential project isolation](kurdlove-api-auth-project-scope-2026-09-27.md) supersedes the global-slot and unchanged-web descriptions below. The removal protocol now uses provider/backend-bound v2 addresses, with explicit native key policy. Old global credentials and markers remain unopened; alternative-API users must sign in again once. This document preserves the earlier implementation's evidence and failure boundaries.

Status: interrupted native credential removal and same-runtime retry are corrected and locally verified. Physical Keychain/Keystore, process-death and provider acceptance remain open. No backend, admin, real-account, deployment, commit or push changes were made.

## Defects Addressed

1. Clearing the in-memory credential did not prevent a stored token from returning after restart. If native secure deletion failed, the secure token remained. If legacy plaintext deletion failed after secure deletion, the next startup could migrate that leftover token back into SecureStore.
2. Retrying logout after a storage failure could return without completing cleanup. The public logout action saw no in-memory token, while the persistent credential was still present. The existing error said to retry, but that retry did not finish the operation.

Eight initial iOS/Android source cases failed before the new removal protocol. The final suite includes interruptions before and after individual storage acknowledgements, not only successful deletes.

## Implementation

Only the native branch of `rork-2026-main/expo/lib/api/client.ts` gains the removal protocol. Existing web credential behavior remains unchanged. Supabase's own encrypted session store is not rewritten.

- A non-secret, versioned removal marker is written and read back before deleting the native credential or its legacy plaintext copy. It contains only a version and removal flag, no token, identity, password or profile content.
- Startup checks that marker before reading either credential. A recognized marker resumes deletion and returns no token; it never migrates an old plaintext copy. Unavailable storage still gives the existing translated error and can be retried.
- The marker remains after successful cleanup. It is not automatically expired, compacted or removed merely because the credential is absent.
- A subsequent new credential may release the marker only after SecureStore persistence is read back and matched, and the old plaintext copy is removed. The marker removal is also checked.
- Unknown, damaged or future marker formats fail closed without overwriting the record or deleting the associated credentials. Error text never includes the marker's contents or the native exception.
- Recovery and normal credential writes use the same ordered queue. Revision checks prevent delayed reads, cleanup and expiry notifications from clearing a replacement login in the same app runtime.
- Failed native logout keeps a pending in-memory removal intent. A later credential/scope read retries the already-requested cleanup instead of silently treating it as finished. Successful retry emits the existing session-expiry event once; a newer login cancels an old retry's authority.

The actual `logoutLiveUser` function is tested against the changed client adapter. The retry completes without a second request using the old credential. The actual `restoreStoredAccess` callback is also tested: pending cleanup shows the existing restoration error, and successful retry resets access without adopting the removed user.

## Failure Boundaries

| Situation | Result |
| --- | --- |
| Marker persisted; SecureStore unavailable or deletion fails | No credential is restored. Cleanup remains failed/retryable and the marker survives restart. |
| Secure deletion succeeds but plaintext deletion fails | The remaining plaintext copy is blocked from migration. Next cleanup removes it. |
| A write/delete succeeds but its acknowledgement is lost | Persisted marker still blocks old credentials; cleanup is idempotent. |
| Marker cannot be persisted at all | Error remains visible and this runtime retains a pending removal intent. A process exit before any durable record exists cannot preserve that intent; the old credential may still exist at restart. This is explicitly tested, not reported as completed logout. |
| New login fails before marker removal | The marker stays and restart cannot restore an old credential. |
| New login has been verified, marker removal commits, but its acknowledgement is lost | This runtime reports a storage error; a restart may restore the verified new credential, never the previous one. This protocol does not claim an atomic transaction across both stores. |
| A newer login arrives during queued cleanup/retry | Cleanup finishes before the newer persistent write, and old completion cannot emit expiry for the newer session. |
| Unknown marker content | Data is preserved and access is refused; there is no automatic reset/import of unknown metadata. |

This marker tracks the existing legacy credential slot. It does not prove backend project identity, change key accessibility, revoke a server token or erase external backups. It is not protection against malicious modification of app storage or an older downgraded client that does not understand the marker. Multiple independent native processes and reinstalls need separate acceptance. The earlier app-owned backup rules still require a new native binary.

## Verification

Final selected scan: `tmp/master-scan/2026-09-27T16-25-33-883Z-1dd9fdbe/results.json`.

| Check | Result |
| --- | --- |
| Credential storage/restart/action tests | 98 PASS, including 74 added cases; see `api_auth_storage.log` in the final scan directory |
| Existing session/account races | 18 PASS; see `api_session_races.log` |
| Selected scan groups | 24/24 PASS; 203 other registered groups were not run in this selection |
| TypeScript, lint, source/config/routes/runtime/network/secret checks | PASS in that same final scan |
| Auth mutation/provider/session, Supabase storage, settings, draft and language regressions | PASS in that same final scan |
| Normal web/iOS/Android exports | PASS; `tmp/api-logout-recovery-final-export-2026-09-27/metadata.json` |

Final bundle identities:

- Web: `entry-c102e21d4aeba3a266570f88524f52df.js`.
- iOS: `entry-6d003a7dc9f9630f2e6575c743e72a12.hbc`.
- Android: `entry-c934c02f690f97022452ecfe5ec5155a.hbc`.

The tests use fabricated tokens, controlled storage failures and fresh module instances sharing isolated in-memory stores to simulate restart. They do not access real accounts or use a real mobile key store. The existing delayed-read race fixture now delays the credential read specifically, so it does not deadlock unrelated marker reads. The final exports have demo mode and E2E authentication disabled. Existing Sentry organization/project configuration warnings remain.

No UI redesign was made, and no new browser screenshots, native binary, OS process kill, real logout/provider request or physical-device acceptance is claimed. Earlier scans/exports from this turn precede the retry fix and are not the final evidence above.

## Next Work

1. Bind persisted API credentials to the configured backend identity and review the key accessibility/migration policy. The API adapter is also used as a Supabase token cache, so provider transitions need explicit contracts. Do not silently assign existing unbound credentials to a new environment.
2. Review the push installation key's accessibility and its reinstall/device-transfer behavior separately.
3. Add iOS backup exclusion for durable private event-cover files, including existing files and replacement writes, without making recovery files evictable.
4. Introduce versioned encryption of current, proven registration/profile drafts, then other sensitive local stores with store-specific ownership, interrupted migration and deletion tests.
5. Run physical iOS/Android restart, locked-device, storage-failure, reinstall and transfer tests against an identifiable native candidate. Test provider/session revocation and any required multi-process behavior in the agreed test environment.

The broader [storage inventory](kurdlove-device-storage-backup-2026-09-27.md), [retention rules](kurdlove-device-draft-retention.md) and [three-part execution plan](../PLAN.md#execution) remain active. This closes a specific native credential-removal defect, not the whole launch checklist.

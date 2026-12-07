# Push Environment and Account Isolation

Date: 27 September 2026. Scope: active Expo native/web push metadata, alternative-API device registration/removal and the two settings callers.

Status: the scoped changes below are implemented and locally verified. No backend, admin, real account, provider configuration, commit, push or publication changes were made. This is not full push or launch acceptance.

## Reproduced Findings

All six initial regression cases failed against the previous implementation:

- A different backend could restore registration for the same user ID.
- Local-only registration appeared as live registration.
- A different EAS project could replay a pending removal.
- Unbound legacy state was treated as current state and deleted during cleanup.
- Alternative-API registration and removal did not verify the supplied expected user before mutation.

## Changes

1. New registration/removal addresses are SHA-256 names derived from version 3, normalized provider/backend/API destination, EAS project, native/web surface, live/local mode and user ID. The existing shared API configuration normalizer is reused.
2. Scope is captured before asynchronous work. Observed configuration changes invalidate that runtime, including changes during hashing or storage reads. Invalid configuration, conflicting EAS project IDs and invalid owners fail without guessing an address.
3. Missing EAS configuration cannot start native remote registration/removal. No project is invented. Rotation of a public Supabase key alone does not change the namespace.
4. Native operation cancellation is scoped to the same identity. Clearing local state cannot cancel live permission work or remove its saved state/journal. Options are captured once, so later mutation cannot turn a local operation into a live one or trigger an unintended permission prompt.
5. Both settings screens pass the current mode for restoration and cleanup. Effects cancel older reads and reload on mode changes; the profile settings screen clears the previous result while loading.
6. Web has a separate address, ordered verified writes/deletes and cancellation of older pending writes. It remains an unavailable/native-required push surface; this adds no browser push delivery.
7. Alternative-API operations capture the credential/revision, verify its user through the existing `/api/auth/me` endpoint and pin that credential on the device request. Late responses after account or credential changes are rejected. Native permission/token/storage steps retain an account guard throughout the operation.
8. Alternative-API removal requires a boolean response instead of coercing an absent or malformed result to success-like state. No server endpoint or schema changed.

Hashing separates addresses; it does not encrypt metadata, authenticate mutable local records or replace server authorization. Installation identity remains app/device-wide under the secure policy implemented in the [previous delivery](kurdlove-push-installation-storage-2026-09-27.md).

## Upgrade and Recovery

- Old `kurdlove_push_registration:<user>` and `kurdlove_push_removal:<user>` entries are not read, migrated, replayed or deleted. They do not prove their originating backend, project or mode.
- New scope starts without a confirmed local registration. The user must explicitly enable/disable notifications in the intended environment to establish current state. An absent local record does not prove that the server has no existing device registration.
- Unproven old pending-removal intent is retained but is no longer automatically replayed. Its ownership-aware recovery is an open release gate, not completed migration. Existing remote registrations are not automatically revoked by changing the local namespace.
- Known version-3 pending removals still survive restart and retry only in their original account/environment. Switching back to that configuration restores access to its state.
- Explicit disable still uses the existing server's app/device installation semantics. The server API does not gain per-EAS-project removal isolation from this client metadata change; one backend's device registration/ownership model is unchanged.

## Verification

Final selected scan: `tmp/master-scan/2026-09-27T18-11-44-060Z-40d15e80/results.json`.

| Check | Result |
| --- | --- |
| New environment, mode, API-account and settings cases | 85/85 PASS |
| Existing native installation/migration cases | 92/92 PASS |
| Existing push registration/account cases | 55/55 PASS |
| Notification boundary and read-state cases | 39/39 and 16/16 PASS |
| Selected scan groups | 27/27 PASS; 200 other registered groups not run |
| API credential/session cases | 196/196 and 18/18 PASS |
| TypeScript/lint | No errors; two existing draft-cleanup effect warnings remain |
| Source, routes, runtime, network, secrets, settings/auth/draft and language checks | PASS in the selected scan |
| Normal local web/iOS/Android exports | PASS; `tmp/push-environment-final-export-2026-09-27/metadata.json` |

Bundle identities:

- Web: `entry-2eb5e39e843ef0cb94a6e429a74d1bbf.js`.
- iOS: `entry-6ad63ac5899d87d537c809a9ff95f421.hbc`.
- Android: `entry-972d80bb57fc0fbae3abdff73307e9ff.hbc`.

The new suite is part of the existing `push_contract` scan. Source tests use fabricated identities, controlled storage and API responses; they do not call real providers. Existing central-transport regressions are also run. Exports are JavaScript/Hermes outputs, not signed native binaries. Sentry organization/project warnings remain. No visual layout changed and no new browser/native screenshot acceptance is claimed. Settings changes were reviewed for effect dependencies, stale callbacks and existing screen-account guards.

## Next and Remaining Gates

### B04 Logout Reconciliation: 30 September 2026

The stale logout assertion recorded in the consolidation report is now reconciled. The active screen already passes `{ registerDevice: isLiveMode }` to cleanup, awaits unregister before clearing its scoped registration, and checks its captured account before sign-out. The old integrity assertion required the earlier unscoped spelling. Only that assertion was corrected; no application behavior was changed to satisfy it.

- [16/16 new executable checks and source hashes](verification/b04-logout-2026-09-30/results.json): the actual extracted logout handler is exercised for double confirmation, local mode, remote cleanup failure, local cleanup failure, failed/cancelled sign-out, retry and account invalidation after each async boundary. Mode arguments are checked outside the handler's intentional error-catching. A mutated unscoped call is detected by the same assertion.
- Two cases combine that handler with the actual native push modules, isolated storage and mocked server responses. Failed remote disable retains the scoped installation-only removal journal after logout clears registration; another account cannot replay it, and the original account can retry after restart. Other-account/local-mode records and unproven legacy bytes stay untouched. This only proves failures after the journal was successfully persisted, not guaranteed remote revocation on every possible crash or storage failure.
- [Existing push suite plus the new check](verification/b04-logout-2026-09-30/push-suite.txt): seven groups, 358/358 checks pass (45 notification boundary, 16 read state, 55 registration/account, 92 installation storage, 85 environment, 49 recipient/runtime, 16 logout). The first suite run exposed an outdated test fixture: two settled notification requests omitted their required `updates` object. The fixture now supplies its actual notification update; production code and acceptance expectations were not weakened. The new logout suite is included in the existing push integrity entry point.
- Existing auth mutation tests: 63/63 pass. No UI, backend, database, account, admin/MFA, provider settings, commit or deployment changed. Tests use in-memory storage and fake remote adapters; they are not OS/device or live server evidence.
- The broad `implementation-integrity-check.cjs` still fails a separate source assertion for shared-entity UUIDs in `lib/api/social.ts` (assertion around line 1532). It failed both before and after this correction. The logout failure is gone; no whole-integrity pass is claimed. Reconcile this exact assertion with the delivered sharing evidence under C04, not by reopening the whole scan.

**Remaining B04 code boundary:** old unbound registration/removal records are preserved but cannot establish their backend/project/mode; they are not safely migrated or remotely revoked. Current native/web registration readers also return `null` for malformed records, so absence and unresolved metadata are not distinguished in the UI. Ownership-aware recovery and an honest unresolved state are still required. The next step is this named metadata boundary, not another logout review. Never infer old ownership from the currently signed-in account, blindly delete old bytes, or replay an old removal against the current backend. Real device/server registration and delivery remain H06/T14.

### B04 Unresolved Metadata Protection: 30 September 2026

This follow-up supersedes the malformed-reader and unresolved-presentation findings above, not the historical test results. It also replaces the earlier no-legacy-read policy with presence-only detection when current-scoped registration and removal records are both absent. Legacy values are not interpreted, migrated, deleted or replayed.

- Native and web now share a strict storage inspector. Invalid JSON, unsupported shapes/statuses, invalid timestamps/tokens, extra fields, excessive payloads and invalid removal IDs produce an explicit unresolved state. An I/O failure is also displayed as unresolved by both settings screens instead of appearing as no saved registration.
- Unresolved data is preserved. Registration, save, clear, unregister and preview cannot overwrite it, prompt for permission, schedule a notification or start a remote mutation. Account/environment checks remain around asynchronous boundaries.
- A known current-scoped removal journal is shown as pending, with an honest warning that notifications may still arrive. Its existing account-bound retry path remains usable. Valid current-scoped metadata can operate independently of old unbound bytes; this is not live confirmation of server ownership or successful legacy recovery.
- The three new messages have Sorani translations. Existing screen cancellation guards remain; no navigation or layout redesign was introduced.

Evidence for this candidate:

| Check | Result and boundary |
| --- | --- |
| [New metadata cases and source hashes](verification/b04-metadata-2026-09-30/results.json) | 55/55; actual modules, isolated storage and fake remote adapters |
| [Complete local push suite](verification/b04-metadata-2026-09-30/push-suite.txt) | 413/413 across eight groups |
| [Actual status-section renders](verification/b04-metadata-2026-09-30/visual.json) | 18/18: 320/390/412 widths, English/Sorani, corrupt/legacy/pending states; no overflow, browser errors or network requests |
| Expo TypeScript and scoped ESLint | PASS, zero errors/warnings in the changed files |

The visual check renders the actual status section with the real text/font/catalog, not the whole settings screen or a native binary. Two screenshots were inspected directly. Existing test expectations were updated only where null/no-read behavior intentionally changed; two concurrency tests now wait for the actual in-flight RPC rather than a fixed microtask count. No backend, database, provider, admin/MFA, deployment or publication changed.

**Remaining B04 boundary:** local quarantine and honest presentation are delivered. Unknown records still cannot prove their original backend/project/mode and have not been remotely revoked or recovered. Do not reset them using the current account as assumed ownership. Next reconcile existing staging evidence for the active Supabase registration/disable contract, then test only missing server-ownership cases. Physical delivery/opening remains H06/T14. Single-runtime queues do not establish cross-process atomicity or authenticity of mutable local data.

### B04 Active Server Ownership Contract: 30 September 2026

The next named server boundary has now been tested in the existing staging project `jajzwkfwuoxkvisvznet`. The [August lifecycle report](native-push-preactivation-hardening-report-2026-08-02.md) remains historical queue/claim/receipt evidence on a different project. It was not rerun or relabeled as current staging ownership evidence. This follow-up covers the previously missing registration, account-transfer and disable boundaries only.

| Evidence | Result |
| --- | --- |
| [Ordinary-role database cases](verification/b04-server-2026-09-30/rollback.json) | 63/63 PASS; all fixtures rolled back |
| [Real Auth/HTTP and actual app API functions](verification/b04-server-2026-09-30/http.json) | 38/38 PASS; both temporary ordinary accounts, sessions, profiles and devices removed |
| `b04-push-server-safety-check.cjs` | 8/8 local probe guards PASS |
| `b04-push-http-safety-check.cjs` | 15/15 local probe guards PASS |

The checks cover anonymous RPC denial, direct table write denial for both members, own-row read isolation, duplicate registration, two independent installations, token rotation, account transfer, late cleanup from the previous account, explicit re-enable, repeated disable and restricted-profile rejection. HTTP calls use actual `lib/api/push.ts` registration/removal functions through the installed Supabase client with real ordinary AAL1 sessions. The harness supplies fixed account context; asynchronous native account changes were already tested locally and were not reclassified as HTTP/device proof here.

Four setup failures were retained, not counted as product defects: an invalid `paused` enum ([first attempt](verification/b04-server-2026-09-30/diagnostic-1.json)), fixture preparation retaining ordinary JWT claims ([second](verification/b04-server-2026-09-30/diagnostic-2.json)), and two attempts to mark an intentionally minimal synthetic fixture complete ([third](verification/b04-server-2026-09-30/diagnostic-3.json), [fourth](verification/b04-server-2026-09-30/diagnostic-4.json)). Each attempt rolled back, removed its fixture identities and independently confirmed unchanged existing state. The final synthetic case is explicitly an incomplete synthetic profile, not proof of isolated rejection of an otherwise complete synthetic profile. No profile guard was bypassed or changed.

The final database report records hashes of the four active function definitions and 193 recorded migrations. Both final probes independently compare before/after digests of existing Auth users, profiles, settings, devices, notifications, queue/attempt rows, flags, migration ledger, relevant functions, ACLs, policies and triggers. They match. HTTP fixture creation/deletion is intentional; Auth audit/rate-limit counters are not claimed byte-identical. No notification was inserted or sent, no provider/worker was contacted, and no database function, migration, feature flag, administrator or MFA setting was changed.

**Contract limitation:** the existing server treats supplied token/installation values as client assertions and permits same-device account transfer. These tests do not attest physical device possession, recover an unknown legacy environment, or establish simultaneous multi-session ordering. A namespaced local record is not proof of remote revocation. The current account's disable call cannot disable another account's row; independent installations remain intact.

**Remaining/next:** the named sequential server registration/disable boundary is delivered. Preserve unresolved legacy records until independent provenance is available; do not replace quarantine with guessed recovery. Provider receipt/delivery and physical receive/open acceptance remain H06/T14. The inactive alternative API sender is not approved by this Supabase evidence. The next independent code remainder is B05's sensitive-draft encryption and iOS private-file backup boundary, not another general push scan.

1. Follow-up: client presentation, owned-record opening and alternative-provider resume are now addressed in the [recipient/runtime delivery](kurdlove-push-recipient-runtime-2026-09-27.md), with separate regression evidence. The unchanged API sender still lacks recipient/notification identity and has a privacy-sensitive payload contract; activation and end-to-end acceptance remain open. This metadata delivery alone never established whole-flow safety.
2. Unresolved-state protection is delivered above. Recovery or remote revocation of old unbound/damaged metadata still requires independent provenance; preservation is not a completed migration.
3. The named staging account/registration/disable contract is now verified above. Real device-token possession, provider acceptance and delivery remain distinct; account-pinned credentials and fake test token strings do not prove these.
4. Complete native provider delivery, background/foreground, permission revoke, restart, lock/unlock, reinstall and device-transfer acceptance. A cancelled or failed local completion cannot undo a remote mutation that already reached the server.
5. Continue iOS private event-cover backup exclusion and versioned encryption of proven registration/profile drafts. Broader legacy cleanup, remaining app/admin work and the two existing lint warnings stay in the [three-part plan](../PLAN.md#execution).

The queues are single-runtime ordering, not cross-process transactions. Configuration changes are blocked when observed; this does not protect against malicious runtime code or independent old clients. A valid local/live configuration is required even for the local preview metadata path. No old backup copies or unbound legacy entries were erased.

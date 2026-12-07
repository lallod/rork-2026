# Push Handoff and Durable Removal Retry

Date: 2026-09-12. This starts the next-work list with notification handoff and the client part of offline logout. No backend code, migrations, production configuration, admin accounts, provider settings or live records were changed. Nothing was published, committed or pushed.

## Implemented

1. The root-layout runtime now waits for a mounted navigation root, restored live access, a specific account, and completion of the auth/consent/onboarding route transitions. A separate verified account ID is invalidated when Auth adopts another user and is only set after that user's profile/consent check succeeds. This prevents using a new Auth ID with the old account's access state. Password recovery and the mobile admin boundary cannot consume a pending push. Ordinary route changes do not restart the runtime; account/access changes clean it up.
2. The native runtime is pinned to the account which started it. A retained response can be revisited after signing into its owner account, but cannot navigate or mark read for another account. Existing ownership checks remain mandatory.
3. Returning to the foreground retries retained responses and registration cleanup. Concurrent resume events share one in-flight operation. The new AppState listener is removed along with the notification listener.
4. Successfully handled warm responses are cleared too, preventing a normal runtime remount from replaying them. Before clearing, the runtime rereads and compares the native response identifier/action; it does not deliberately clear a newer response discovered during the operation. Two regression tests reproduced the previous failures before this correction.
5. Native device removal now records the installation ID under an account-scoped durable key before calling the existing removal RPC. It stores no access token, refresh token or push message content. Clearing local registration at logout preserves this removal record.
6. Pending removal is retried using the same account's current session at authenticated runtime startup or foreground resume. It runs before automatic token refresh. Remote/storage failures preserve retry evidence; successful removal stores an off state and clears the pending record. A successful explicit re-enable supersedes the old pending disable; a failed re-enable does not.
7. Automatic registration refresh no longer opens a permission prompt. A user-triggered registration can still ask for permission. Revoked permission follows the same durable removal path.
8. The route smoke now checks rendered text (`innerText`) instead of raw DOM text. Hidden noscript, script, style and display-none content can no longer make an otherwise blank app pass the content check.

## Verification

- `notification-boundary-behavior-check.cjs`: 39 passing cases, up from 24. Tests include the actual root-layout bridge and access-context callbacks with isolated hook lifecycle, readiness predicate, native-response cache, listener cleanup and current-account API fixtures. Delayed and superseded access restoration are explicitly exercised.
- `push-registration-account-check.cjs`: 55 passing cases, up from 43. The 12 new cases cover durable retry across a fresh client instance, account isolation, repeated failure, explicit re-enable, storage failure, corrupted records and permission prompting.
- Together these add 27 regression cases. The existing 16 notification-read-state cases remain in the push gate.
- Final source/artifact scan: **71 PASS, 34 stages not selected**. Evidence: `tmp/master-scan/2026-09-12T16-12-41-676Z-55048a25/results.json`. This ran after the final source changes, route-test hardening and normal web export. It includes current Expo TypeScript/lint and local admin/source/security gates. No target database was selected and live writes were disabled.
- Full local-fixture interaction suites: **80/80 English** at 390x844 and **80/80 Sorani RTL** at 360x800. Both final runs used `entry-4b6607275d72c8dfd18b05ecdd181881.js`, including the verified-account handoff change. Notification, Premium and push-settings screenshots were generated; the final Sorani settings screenshot was inspected at `tmp/push-settings-browser/360x800-ckb/settings.png`.
- After fixture testing, `pnpm rork:web:smoke` restored a normal artifact with demo access and E2E auth disabled: `entry-585ae5925de3252f51374a8eedec7ea3.js`. Sentry automatic upload and Expo telemetry were disabled for this export. Nothing was deployed.
- The hardened signed-out route smoke then passed **71/71 registered test routes** at 390x844 on that normal artifact. Evidence: `tmp/push-handoff-signed-out-routes-20260912.json`. It checks rendered content, the expected route-level access boundary, overflow and selected fatal browser errors; it does not authenticate against a real account.
- Two isolated browser probes exercised the actual `readPageHealth` implementation: a page containing only hidden/fallback/script text returned empty visible text, and adding a visible app message returned that message. These are separate from the 27 permanent push regression cases.
- iOS and Android JavaScript exports pass. Evidence: `tmp/push-handoff-native-export-20260912/metadata.json`; iOS bundle `entry-b237d8f08c4872199d125dcb96146a3e.js`, Android bundle `entry-77969bd4fb21f5726c990a8c144bc7d7.js`. All 42 iOS and 46 Android bundle/asset references exist. These exports used `--no-bytecode`; they are not signed native binaries, simulator runs or device acceptance.

## Limits and Remaining Work

- Offline logout is **partially addressed**, not a complete server-revocation solution. The existing removal RPC requires the original account's authenticated session. If the user stays signed out or signs into another account, that old account's record cannot be replayed safely. Server-side session/device revocation still needs a separately approved design and verification. No old credentials are retained to work around authorization.
- Retry occurs on authenticated startup/foreground resume, not on every network transition while the app remains foregrounded. Storage failure, app-data erasure or uninstall can prevent retention of the local journal.
- This journal covers callers of the shared native unregister operation, including Settings logout and explicit push-off. It does not add push cleanup to every other logout/forced-session-expiry path.
- Expo's separate get/clear APIs are not an atomic compare-and-clear transaction. The identity reread protects the tested ordering, but this report does not promise atomicity against every native event interleaving or durable duplicate protection if the native cache itself fails.
- These fixtures are not native operating systems, real Expo delivery or server-side RLS execution. Browser tests cannot establish native notification launch behavior.
- The broad Sorani interaction helper checks Arabic-script presence and known English leaks, not the semantic equivalence of every translated success message. Route, control and state assertions add coverage, but human Sorani review is still required.
- The remaining settings workflows (visibility, verification, support and deletion) and independent browser-tab/device writes still require the next focused audit. This round does not mark them fixed.
- Full admin/live-service acceptance, production parity, current provider checks, human Sorani review and a new remote CI result remain separate tasks.

## Next Local Audit

1. Other settings workflows: delayed callbacks during account switching in visibility, verification, support and deletion; verify failure/retry and cleanup behavior for each.
2. Independent browser tabs and client runtimes: conflicting settings/read-state writes and account changes. Current in-process queues do not prove cross-runtime serialization.
3. Fresh admin browser acceptance and dependency checks, followed by a new CI run only after the current changes are committed and pushed. Do not create another admin or alter the existing account's credentials or MFA.
4. Separately plan authenticated server-side push revocation, production parity and provider acceptance. Local green checks do not satisfy those gates or approve publication.

## Reference Contracts

- [Expo notification APIs](https://docs.expo.dev/versions/latest/sdk/notifications/): initial response retrieval, response listeners and clearing the last response are distinct APIs.
- [React Native AppState](https://reactnative.dev/docs/appstate): foreground transitions and subscription cleanup.

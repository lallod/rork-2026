# Push Registration and Settings Follow-up

Date: 2026-09-12. Local client changes only. No commit, push, deployment, provider activation, SQL, RLS, migration or production-data changes. The existing admin account and earlier uncommitted work are preserved.

## Confirmed issues addressed

1. Push registration and removal did not accept the initiating account. Their Supabase paths now verify that account and pin its session credential on the individual RPC request. This prevents the Supabase client's later transport-token lookup from silently using a different account. Late responses are rejected. No credential is logged or persisted by this change.
2. Account changes during permission lookup, permission prompts or Expo token retrieval could register a device for the new session while saving success under the old user. Registration now checks account identity and cancellation through those awaits and before saving state.
3. Concurrent first registrations could generate different installation IDs. Installation-ID creation now shares one in-flight promise, persists before returning and remains retryable after a SecureStore failure.
4. Clearing local registration while a permission dialog or RPC was pending could restore stale registered state afterward. Clearing invalidates pending work immediately; local writes are ordered. Device registration and removal share a queue so a queued disable follows an in-flight registration.
5. Turning push off used only the cached token and swallowed remote failures. A shared unregister operation also uses the installation ID; an actual failure preserves retry state and restores the settings toggle instead of pretending that disable succeeded.
6. Both settings screens could apply late registration or preference callbacks to a new account. An account-scope hook invalidates callbacks on account/data-source changes and unmount. Preference callbacks carry their original scope and release each pending key at hook level. Push storage-read failures are caught, and previous account state is cleared while loading.
7. Foreground notification handlers always enabled banner, sound and badge, even for another account. Both native entry points now share a handler that requires the current Supabase recipient. Signed-out, missing-recipient and foreign-recipient notifications are suppressed in the foreground.
8. Local push previews could use an old account's saved registration and omitted recipient metadata. They now check their initiating account and include recipient identity, and their screen callbacks ignore stale completions.
9. A corrupted stored `registered` record without a token was treated as enabled. Native and web parsing now reject that state.
10. Visual inspection found active switch thumbs shifted outside their tracks on Sorani RTL. Both settings screens now use direction-aware start/end alignment instead of a fixed positive X translation, and tracks cannot shrink. The strict browser scenario checks every visible switch thumb stays inside its 44-pixel track.

## Verification

- The initial regression run reproduced 14 failures among 17 cases before the corrections.
- The expanded `scripts/push-registration-account-check.cjs` passes 43 cases against actual client API/native registration/presentation code, extracted settings handlers and the actual network-policy checker with isolated storage, Supabase, Expo and React lifecycle fixtures.
- The existing 24 notification-boundary and 16 notification-read-state cases also pass. All three suites run through the existing push-integrity gate; no test sends a real notification or changes a live database.
- Active Expo TypeScript and lint checks pass.
- The first five selected browser scenarios passed on English mobile, Sorani mobile and desktop, but visual review still caught the switch defect. The final rerun includes explicit track/thumb bounds assertions instead of relying on action success alone.
- Final fresh web export: `entry-b1ef674e423ccc1554a7abf8b0362db9.js`, 3,966 modules. Fifteen selected browser scenario runs pass: five each at 390x844 English, 360x800 Sorani RTL and 1280x900 English; 75 unrelated scenarios per run were not selected.
- The strict push scenario covers both settings entry points, unavailable-on-web state, repeated attempts, reload persistence, local-preview control and switch-thumb bounds. Screenshots were inspected in `tmp/push-settings-browser/{390x844-en,360x800-ckb,1280x900-en}/settings.png`.
- Native JavaScript export artifacts were generated for both platforms with `expo export --platform ios --platform android --max-workers 1 --no-bytecode`. The final metadata references iOS bundle `entry-1f00f0ab209e144cd667d7ea7fa3ede9.js` (8,866,437 bytes, 41 assets) and Android bundle `entry-90ac412ca59ad3160ebfead363308b5c.js` (9,023,582 bytes, 45 assets); every referenced file exists. These are JavaScript bundles, not signed native builds, Hermes bytecode or device execution. Artifacts are under `tmp/push-registration-native-export-20260912`.
- The generic master-scan invocation was rejected by the execution safety reviewer; after inspecting the selector, an explicit list of the 71 local-only stages was approved. No target-read/write or admin-account stage was selected.
- The first completed local scan returned 70 PASS / 1 ERROR because the network checker disallowed the new per-request authorization header in `lib/api/push.ts`. Only that API file was added to the authorization-header allowlist, not the fetch allowlist. Four regression cases verify that its pinned header is accepted, direct fetch there is still rejected, credentials in ordinary screens stay rejected and the existing central API transport remains allowed.
- The final explicit local scan completed successfully: **71 PASS, zero errors; 34 stages not run**. Evidence: `tmp/master-scan/2026-09-12T15-26-36-969Z-90d86a20/results.json` and `summary.md`. This includes the updated push gate, network policy, Expo typecheck/lint, translation coverage, local admin checks and repository housekeeping. Non-local/device/provider acceptance is not established by this result.
- The whitespace check passes. Existing uncommitted membership and notification changes remain intact; no commit or push was performed.

## Still Open

- Subsequent work: the client handoff after sign-in is implemented and tested in the [push handoff and retry follow-up](kurdlove-push-handoff-retry-2026-09-12.md). That report supersedes this earlier open item; native/provider acceptance is still separate.
- Foreground filtering cannot prevent an operating system from presenting an already-delivered background/terminated-app notification. Physical-device acceptance, server-side device revocation and provider delivery remain required.
- If remote unregister fails during logout, logout still proceeds. The subsequent handoff/retry follow-up adds a durable installation-ID journal and same-account retry, but signed-out server revocation remains open.
- API credential binding here covers the active Supabase push RPCs, not every legacy API endpoint or other module in the app. Server authorization remains mandatory.
- Other settings workflows, including visibility, verification, support and account deletion, require their own late-callback audit; only the shared preference and notification paths described above are covered here.
- Queue guarantees are within one JavaScript runtime, not across independent browser tabs or devices.
- Signed iOS/Android builds, OS permission changes, screen readers, real remote delivery and production migration/function parity remain release gates. Nothing in this report authorizes publication.

## Reference Contracts

- [Supabase RPC client API](https://supabase.com/docs/reference/javascript/rpc). The installed `@supabase/postgrest-js` 2.108.2 implementation exposes per-request `setHeader`, and the installed Supabase `fetchWithAuth` preserves an explicit Authorization header. Regression fixtures exercise account switching at transport startup.
- [Expo notifications](https://docs.expo.dev/versions/latest/sdk/notifications/). Native permission/token operations, local previews and foreground presentation are separate from physical push-provider delivery.

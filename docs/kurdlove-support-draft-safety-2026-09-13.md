# Support draft and submission safety

Date: 2026-09-13. Sixteenth bounded local package, continuing P01/R08. Not a launch approval.

Historical handoff: the subsequent [seventeenth package](kurdlove-synthetic-profile-safety-2026-09-13.md) addresses synthetic profile safety transport and its profile/chat UI. The older next-step wording below records this package's original boundary, not the latest work queue.

## Reproduced and corrected

An isolated probe of the original settings functions produced **two live submissions from two same-render calls**, overwrote a malformed local queue, and confirmed there was no unsaved-change hook. These are source-fixture findings, not production incidents.

- Support state now belongs to a separate module-level, account-keyed form. Switching account or data mode remounts it. A temporary profile reload does not erase its draft; live submission requires the loaded profile to match the authenticated owner.
- Topic-only changes and all entered text trigger the existing translated discard/cancel flow. Clean and confirmed forms can leave normally. Navigation remains blocked during submission, including the synchronous interval before React updates the button.
- Synchronous refs stop duplicate calls and field changes before the next render. Late success/failure from the departed form does not clear, navigate, show feedback or refresh caches for its replacement.
- Confirmed requests retain readable text and show a dedicated success state. Cache invalidation failure cannot turn a confirmed send into a failed send. The button stays disabled for that completed form.
- An attempted write with an unknown response preserves the text, shows safe English/Sorani feedback and blocks blind repetition in the same mounted form. Pre-write local read/parse failure remains retryable.
- Local-only queue updates are serialized within this runtime. Invalid/unreadable data is never replaced with an empty queue. Existing valid records, including closed records and extra properties, survive merges. The original account is checked after the async read and before starting the write. Local record IDs use the existing Expo UUID facility.
- Feedback is next to the submit control and wraps instead of being truncated to two lines. Existing 44px topic/submit targets are retained. No redesign of other settings or changes to backend support/report contracts.
- The translation inventory now treats `accessibilityLiveRegion` as a technical enum, not a word to translate, with a regression assertion. New support feedback/internal fallback strings have Sorani entries.

## Verification

- **40/40 new actual-source isolated checks PASS**, `scripts/support-draft-safety-check.cjs`. Includes duplicate starts, locked edits, uncertain response, stale accounts, local queue corruption/concurrency and cache failures. Network/storage are mocked.
- **26/26 existing settings/account probes PASS**. Their two support tests now wait on the extracted async callback and assert no effects after an account change. The implementation guard still requires live support to call the report API, now after setting its immediate attempt lock.
- TypeScript/lint and implementation integrity PASS. Sorani coverage PASS: **3,089 active user-visible source texts, zero missing**. This is catalog coverage, not human language or native typography acceptance.
- **15/15 focused browser scenario runs PASS**: five cases each at English 390x844, Sorani 390x844 and English 360x640. Cases cover confirmed storage/navigation, topic draft cancel/discard, text draft cancel/discard, corrupted queue repair/retry, and a simulated stored-write acknowledgement loss. All use isolated local fixture data, not real support requests. The previous success assertion could pass merely because Help Center was visible; it now requires the success state and exactly one additional stored record.
- Screenshots: `rork-2026-main/expo/.tmp/support-draft-safety/{en-390x844,ckb-390x844,en-360x640}/`. Five images per viewport show discard, preserved draft and unknown response. Representative screenshots were visually inspected. No screenshot-before claim is made; the before evidence is the failing source probe. Browser interaction and layout checks found no page errors or horizontal overflow.
- The repository Playwright suite was used because the `agent-browser` CLI is unavailable. These are browser viewports, not emulated or physical native keyboards, back gestures, VoiceOver or TalkBack.
- Normal web export PASS with demo/E2E access disabled and authentication required. **71/71 explicitly selected signed-out routes PASS** at 390x844, with no captured page errors or horizontal overflow. These are access-entry checks, not authenticated acceptance. The temporary browser server closed. **88/88 default local master stages PASS**; the runner leaves **34 other stages unrun**.

## Remaining boundaries

1. Support drafts and unknown-attempt locks are in memory only. Leaving/remounting/restarting can lose that context. No durable support request ID, server reconciliation, exactly-once guarantee, request history or cross-device retry was added. Do not treat the mounted-form duplicate guard as a complete delivery contract.
2. All errors after starting the report call are conservatively considered uncertain because the current API does not classify definitive rejection versus acknowledgement loss. The UI cannot offer a guaranteed safe retry yet. Existing authenticated self-profile report validation and actual admin receipt still need staging acceptance, including incomplete/inactive profiles.
3. Local fixture support continues using the existing global, unencrypted AsyncStorage queue containing entered text. Its lifecycle/project scope is not redesigned here. Serialization covers one runtime, not independent browser tabs/devices or an already in-flight write. Secure retention, deletion/export coverage and durable drafts remain separate work.
4. The production Supabase path retains the prior account-pinned report transport; the legacy HTTP reporting path and synthetic hide/block transport still require review. Next bounded work: reproduce and secure synthetic safety mutations, then other P01/R08 drafts and recovery contracts.
5. Private report cleanup, journal limits/project scope, atomic post/media and service contracts, approved Dating design, broader UI/RTL/admin work, staging and physical iPhone/Android acceptance remain open in the canonical plan.
6. No database, SQL/RLS/RPC, admin/backend/provider setting changes, real-content writes, deployment, native build order, commit or push. Unrelated dirty files were preserved.

## Evidence identity

Base HEAD: `69f658380854e2dad909d1345e044c22c5ed9fb8`. Results apply to the local dirty working tree, not remote CI or the base commit alone.

Browser fixture bundle: `entry-f919f414844f74b62ce391672b34b155.js`. A subsequent addition translates the internal storage-error fallback only; that string is caught and replaced by already-tested safe form wording. No UI behavior changed after the browser build. The final normal build includes that catalog addition and has test access disabled.

Normal export: `entry-3f8e3b28b9d6cf9e2fa3013606cebcc2.js`, 8,154,855 bytes, SHA256 `91257DE6FE38ECA110176511DC8EBBF395CD6524A1D5F8110428D3D3CE6C0C64`. The existing Sentry organization/project configuration warning remains open; suppressing local source-map upload does not configure the provider.

Existing Metro 8098 (PID 18836) is still running and `/welcome` returns HTTP 200. It serves the development bundle, not this static artifact. The Supabase and web API trees have no diff. Focused whitespace checks pass.

Final master-scan evidence: `tmp/master-scan/2026-09-13T20-56-52-012Z-ee4a46e1/results.json`, completed with **88 PASS**, no failures and **34 other stages unrun by the runner**. This includes the final artifact, i18n, TypeScript/lint, prior account/media/publication regressions and the new support suite. It is not all registered tests or native/staging acceptance.

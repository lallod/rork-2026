# Publication account binding and atomic-row recovery

Date: 2026-09-13. Seventh bounded local package in the remaining-work plan.

## Implemented scope

- The Supabase create APIs for posts, stories, events, questions and service profiles require the caller's expected user ID. All active callers supply it. A stale caller is rejected rather than silently assigning content to the newly signed-in account.
- `withPublicationAccount` uses the existing account-scope and pinned-client helpers. Every creation write, including the service RPC and post-media follow-up, uses the captured token. It never adopts the mutable shared client's later token. Account guards reject stale continuations/results; subscriptions are disposed on success and failure.
- Event, story and question creation supply client-generated primary keys to the existing tables. After an insert error, thrown/lost response or missing acknowledgement, `confirmPublication` performs one exact-ID, exact-owner, non-deleted-row lookup using the pinned client. A failed lookup is still uncertain, not reported saved. There is no automatic second insert, upsert, overwrite or deletion.
- The three creation forms retain request IDs by draft signature for their mounted lifetime. Repeating an unchanged submission, including editing and then returning to an earlier draft, reuses its ID. Media-backed signatures use stable asset IDs rather than expiring signed image URLs. Distinct drafts receive distinct IDs.
- An acknowledged/reconciled event ID remains available if subsequent display-data enrichment fails. Stale account results are rejected instead of exposing a success fallback to another account.
- Legacy HTTP payloads still omit the client-side account metadata. This package does not claim legacy HTTP account pinning or server idempotency.

No database schema, policies, RPC definitions, server functions, provider configuration, admin accounts or UI layout changed. No real content, deployment, commit or push was performed.

## Verification

- 94/94 new isolated cases pass using actual creation API functions, account-scope/reconciliation helpers and form callbacks, with mocked authentication and a limited in-memory query model. Tests cover successful writes, missing/mismatched users, pre-dispatch account changes, sign-out and same-user re-login, token refresh, late results, cleanup, lost committed responses, failed recovery reads, manual retries, duplicate IDs, foreign/deleted collisions and same-ID concurrent calls.
- Existing publication-confirmation 62/62 and creation-draft 66/66 cases pass. The old focused event fixture was updated for the new helper boundary without removing its acknowledged-ID/failure assertions.
- Question regressions pass 25/25, including a new explicit mismatched-account rejection; story regressions pass 15/15. The community query fixture is not a model of database permissions.
- TypeScript and Expo lint pass. The new suite is included in the default master scan and settings/account CI chain.
- Default local master scan: **79/79 stages PASS**, 34 other registered stages unrun by the runner. Evidence: `tmp/master-scan/2026-09-13T12-40-03-621Z-776c1654/results.json`. The scan includes the final formatted application sources, account/auth/media regressions, updated discussion tests, translation inventory/checks, TypeScript/lint and local readiness checks. Its artifact checks ran before the fresh export below; they must not be represented as evidence for that newer artifact.
- Mocked same-ID concurrency is not a PostgreSQL race/RLS test or native/provider acceptance. A fresh normal export is checked separately; no new authenticated browser gallery or physical-device test has been performed in this package.

## Fresh normal artifact

The web export passes with demo/E2E access disabled. The route checker also rebuilt it with normal signed-out settings; both exports produced `entry-700e8f8e9386bab26ed4684008eca478.js` (8,110,819 bytes). SHA256: `DFDF5B3B9AB7D991BDD793D3F62E7E0BF444A2560D82E555A2C1AB3D27C6452E`.

The fresh artifact secret/project-origin check passes: `tmp/master-scan/2026-09-13T12-48-47-161Z-9a07d964/results.json`. An earlier artifact probe ran while the route check was rebuilding `dist` and correctly rejected the incomplete output with no JavaScript files. It was rerun only after the build completed. The first route-result JSON wrapper also encountered build log text; a direct rerun confirmed the default seven signed-out entry routes. These test-invocation issues are not suppressed application failures.

The final route run explicitly selected every checked-in route with `RORK_ROUTE_SMOKE_ACCESS=signed-out` and `RORK_ROUTE_SMOKE_SKIP_BUILD=true`: **71/71 PASS**, no captured page errors or horizontal document overflow, Chromium at 390 x 844. This is normal-artifact rendering/auth-boundary evidence, not signed-in create flows, native or real-provider acceptance. `git diff --check` passes under the repository's normal Windows line-ending configuration.

The existing missing Sentry organization/project warning remains open. Automatic Sentry upload was disabled for the explicit local export; no Sentry configuration or release deployment was performed. No backend working-tree changes are present.

## Remaining boundaries

1. Posts still write the parent and media rows separately and do not have full stable publication identity/reconciliation. The service RPC still has no request-ID parameter. Both can still duplicate after an unknown commit on deliberate retry; these require their own reviewed contract work.
2. Request maps and upload caches live only inside mounted forms. Process termination, reload, another device/runtime, intentional edited resubmission and the separate direct-story entry do not have durable shared recovery. The direct-story caller now supplies the expected owner, but its separate upload/read/cache/navigation lifecycle remains open.
3. Image upload/metadata success followed by signing failure or a lost response can still leave an unconfirmed asset. Reference-aware retention and atomic media publication remain open; no potentially referenced media is deleted by this package.
4. This binds Supabase creation writes and their recovery reads. Existing follow-up display queries (including event enrichment) still use their existing read helpers; account guards reject stale returned results. Legacy HTTP writes, other mutations, independent-runtime auth transitions and full read/cache isolation remain separate work.
5. Existing UUID primary keys are relied on without changing tables. Current staging/production policies, trigger parity and real lost-response/two-user tests still need verification. A returned ID proves acknowledgement/ownership under the selected query contract, not public visibility, moderation approval or an entire completed lifecycle.
6. Native/RTL/Sorani acceptance, remaining drafts, the approved Dating design, admin language-center work and release/manual gates remain in the full plan. This package does not close R01 or R08 globally.

## Next bounded work

Review stable post/media and service publication contracts, then add durable recovery without saving tokens or unnecessarily retaining private drafts. Keep backend changes separate from design work and verify migrations in staging before any approved production rollout. Continue the language and approved visual work after the safety packages.

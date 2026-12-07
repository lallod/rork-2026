# A06: reaction values

## Status

**Activated in staging and passed 142/142 actual Auth/HTTP afterchecks.** This is
evidence for the existing reaction-values remainder in the sole PLAN.md, not a
new plan or full scan. Staging and local source have 182 migrations. The owner
answered "Neste" immediately after the exact single-file staging approval
question. Production, the existing administrator/MFA, flags and schedules are
unchanged. The candidate preparation below remains the historical basis for
this activation; no remaining activation or aftertest is pending for this package.

## Reproduced Findings

- The current post picker includes fire, haha, applause and thoughtful, but the
  AI activity RPC rejected all four. Its client engagement reader also rejected
  these values, so changing SQL alone would still break reading reactions.
- Four ordinary reaction tables accepted arbitrary text on both insert and
  replacement. Current ordinary post controls use eight values; comment, story
  and answer controls use like only. Own-row and actor isolation already worked.

[Baseline](verification/a06-reaction-values-2026-09-29/baseline/results.json):
92 supporting checks, run 754852f9-487d-447f-b4a8-07e49fca692e,
completed 2026-09-29T17:04:06.516Z. Invalid values accepted by the baseline are
reproduced defects, not passing security assertions. All six captured reaction
tables were empty before the disposable fixtures; no existing rows were repaired
or deleted.

## Scoped Correction

[Client](../rork-2026-main/expo/lib/api/syntheticInteractions.ts) accepts the eight
current picker values plus legacy laugh/angry when reading AI engagement.
Like writes validate the normalized value before dispatch, and continue to
require the initiating account and exact server acknowledgement. Existing SQL
normalization of a value such as " LOVE " remains supported. Non-like actions
continue to store a null reaction.

[Candidate 202609290009](../supabase/migrations/202609290009_reaction_value_contracts.sql):

- Five validated CHECK constraints: ordinary posts accept the eight picker
  values; comments, stories and answers accept like; AI activity likes require
  one of the ten current/legacy values, and non-like interactions require null.
- The existing AI interaction RPC changes only its allowed reaction list.
  Visibility, actor binding, permissions, supported action/target combinations,
  counts, acknowledgements and deletion behavior are preserved.
- No data rewrite, policy/grant change, feature activation or admin change.
  Existing incompatible data causes validation to fail instead of being silently
  rewritten. A local SQL test verifies this failure and transaction rollback.

SHA-256: f5be054eb83a5bf4ecd636d88ccbf537989a0fa0c50057c77784a6c2b795abd3.
[Manifest](verification/a06-reaction-values-2026-09-29/candidate-package.json).
[Rollback reference](verification/a06-reaction-values-2026-09-29/rollback-reference.sql)
is documentation only; reverting the RPC would reintroduce the picker mismatch.

## Verification

- [AI client](verification/a06-reaction-values-2026-09-29/ai-client-results.json):
  **133/133**, actual client functions with isolated transport, including all
  current/legacy values, engagement counts, invalid inputs and acknowledgements,
  existing account changes and story handling.
- [Ordinary post client](verification/a06-reaction-values-2026-09-29/post-client-results.json):
  **116/116**, existing affected client/PostCard tests; no full app rescan.
- [Local SQL and probe safety](verification/a06-reaction-values-2026-09-29/local-results.tap):
  **53/53 test entries**, 48 nested SQL cases plus five parent/tool entries.
  Actual candidate SQL in an isolated PGlite schema, including inserts/updates,
  null handling, legacy AI compatibility, unlike and invalid history.
  The actual picker and both client lists are compared, not copied expectations
  alone. Stage/TLS/rollback guards, pinned SQL and unrelated-change rejection
  are covered. This local schema does not simulate the entire Supabase stack.
- [Staging candidate](verification/a06-reaction-values-2026-09-29/candidate/results.json):
  **105/105**, run 2f89e910-91e8-4705-a08f-249f13312035, completed
  2026-09-29T17:09:24.567Z. Real PostgreSQL authenticated role and JWT claims;
  valid/invalid inserts and replacement, own removal, other-user update/delete
  isolation, impersonation denial, AI RPC normalization, legacy values,
  non-like null storage, direct-table write denial and database value checks.
- Both remote transactions rolled back completely. Separate readback confirmed
  identical tracked schema, ACLs, data and migration state before/after:
  7a771104129186680b0799ea12ce41547427215f4c3a37878c7f3ce4cc2344ca.
  Zero temporary Auth users, profiles, AI profiles or activities remained.
- Candidate fingerprint:
  4c4f235affb949da5e7107ab840838a1e534fd461c4b7196df99eee2acd88d24.
  Removing exactly the five validated checks and reverting only the RPC list
  restores the full captured baseline, including ACLs and tracked data.
- No failed remote run or setup retry occurred.
- The Expo TypeScript check completed with exit code 0 and no diagnostics.
  [Source manifest](verification/a06-reaction-values-2026-09-29/source-manifest.json)
  records the exact tested source versions.

## Activation And Actual HTTP Aftertest

- [Activation receipt](verification/a06-reaction-values-2026-09-29/activation/receipt.json):
  run 785cc5a2-22c8-4a39-9891-08be08bd974d, completed
  2026-09-29T17:22:10.592Z. Only the approved SQL and its migration ledger row were
  committed atomically after a locked baseline comparison. Separate readback
  verified five new checks, only the reaction-list change, 182 migrations and
  unchanged existing data. Candidate SQL/hash were not edited for activation.
- [Activation guard tests](verification/a06-reaction-values-2026-09-29/activation/safety-results.tap):
  **6/6**, exact staging/package/baseline required, no commit on precommit failure,
  no automatic retry on uncertain commit, and unrelated changes rejected.
- [Actual Auth/HTTP results](verification/a06-reaction-values-2026-09-29/http/results.json):
  **142/142**, run e714c3e1-fa5c-479a-ae15-9705bc1876b9, completed
  2026-09-29T17:28:16.505Z. Three ordinary real Auth users, Supabase HTTP and actual
  app post/AI reaction functions with a fixture account wrapper. No existing
  administrator or native UI was used.
- All eight ordinary post reactions were written and read back through the app
  function. Four ordinary tables rejected invalid inserts and replacements,
  nulls and wrong-table values. Impersonation/anonymous writes were denied;
  changing/deleting another user's row affected zero rows. Own unlike persisted.
- AI app acknowledgement and engagement reads accepted all current and legacy
  reactions, including normalized input. Other users retained separate state;
  two users produced count two, own unlike preserved the other reaction, and
  final unlike returned count zero. Invalid inputs were rejected both before
  client dispatch and independently by the RPC. The RPC rejected a supplied
  actor parameter, anonymous and direct-table writes were denied, non-like
  storage stayed null and the existing unsupported target/action rule remained.
- [HTTP guard tests](verification/a06-reaction-values-2026-09-29/http/safety-results.tap):
  **7/7**, fixture-only URLs, exact target/actor filters, restricted service-role
  account creation/deletion, origin/token checks and independent cleanup.
- Three test users, their sessions/content/reactions/consents, one cloned AI
  profile and its activity were removed. Every recorded residue count was zero.
  No Storage object was created. Independent before/after snapshots matched:
  1c7d78745b7834362a42914e37f22ad636f56e9e2d5c7ac9a49c0a5935036fcd.
- [Aftertest source manifest](verification/a06-reaction-values-2026-09-29/http/source-manifest.json)
  records the exercised source. No activation/HTTP failure or remote retry occurred.

## Remaining Boundary

This reaction-value and actor-isolation package has no remaining staging
activation or HTTP aftertest. Client changes are local source, not a new mobile
release or production deployment. Target visibility, concurrent counts, locked
identity, the final RSVP slot and the other named A06 server/content boundaries
are not closed by these tests. They remain in PLAN.md; delivered report packages
stay closed. Physical interaction/layout and account lifecycle acceptance still
need their existing tests.

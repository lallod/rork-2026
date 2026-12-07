# Local preferences storage safety

Started 2026-09-13; verification continued 2026-09-14 (Europe/Oslo).
Eighteenth bounded local package: locally verified, with the remaining boundaries
below. This is not a full app or launch approval.

## Reproduced before the fix

The actual `lib/settings/localPreferences.ts` helper was loaded with isolated,
in-memory AsyncStorage. No real account, browser storage or backend was used.
The new suite initially passed 7/53 cases and failed 46/53 cases. These are test
cases, not 46 distinct production bugs.

- Broken JSON was treated as empty data and overwritten by an unrelated update.
- Invalid rows were silently discarded during full saves.
- Existing rows were normalized on write, dropping unknown fields and changing
  values such as a future language identifier on an unrelated account.
- Concurrent read-modify-writes could lose another update or another owner.
- Mutable submitted arrays/maps could change while an operation was waiting.
- Missing, blank or conflicting owners were accepted.

## Implementation

Only the local preferences helper, local tests, test registration and reports
were changed in this package. Existing unrelated worktree changes are preserved.

- Strict parsing distinguishes a missing key or empty array from corrupt,
  unsupported and duplicate-owner data. Both reads and writes reject invalid
  stored data; they do not silently present the helper's normal default result.
- Valid legacy single-row data remains supported. Missing historical fields
  still receive defaults when read, without rewriting untouched fields.
- One module-level queue serializes both exported writers across all owners,
  because they share one storage key. Each queued operation reads fresh storage.
- Submitted data is snapshotted before entering the queue. Invalid owner,
  field types and non-JSON values fail before writing.
- Other owners and their row order are retained exactly. Unknown fields on the
  current owner survive. Notifications, privacy-map entries and language extras
  merge only at their defined map level; untouched nested values are retained.
- Known language-extra values remain authoritative when updating the mirrored
  privacy field; an older mirror cannot override a newer current language choice.
  Unknown metadata in the mirror is still retained.
- Full saves use the same queue and preserve unspecified map entries. Explicitly
  provided scalar values and arrays still replace their corresponding values.
- Rejected writes remain rejected even when storage may already have committed.
  No rollback or automatic replay occurs. A later explicit patch rereads storage;
  repeating the same explicit enabled/list value is idempotent in these tests.
- The queue recovers after read, parse or write failure. It does not repair or
  delete corrupt user data automatically.

## Verification

- `node scripts/local-preferences-storage-check.cjs`: **55/55 PASS** after fixing
  the actual helper. Includes legacy data, corruption, duplicates, owner checks,
  concurrent writers, deep input snapshots, lost acknowledgements and retry.
  The extra mirror-order regression was added during the second source review.
  A further registry regression covers explicit language writes, read fallback
  and preservation of an untouched owner's future language identifier.
- `pnpm rork:check`: PASS. The first TypeScript run caught an `unknown` language
  argument; explicit string narrowing fixed it before the successful rerun.
- `pnpm i18n:check`: PASS, 3083 active user-visible sources, zero missing. No new
  interface text or translation exclusions were added.
- Master-runner policy tests: PASS. `local_preferences_storage` is registered in
  the safe local master scan and the existing CI settings-account check chain.
- Final-source browser matrix: **18/18 PASS**, six scenarios each in English
  390x844, Sorani 390x844 and English 360x640. Covers hide/unhide, block/unblock,
  failed writes, corrupt-store preservation, other owners and cross-screen state.
  The corrupt-data case also asserts the exact Sorani error, not just the presence
  of some Arabic-script text. Each focused run leaves 94 other scenarios unrun.
- Screenshots: `rork-2026-main/expo/.tmp/local-preferences-safety/`, with one
  `corrupt-storage-action.png` per tested language/viewport. These are local test
  data. Sorani 390x844 shows the error; at 360x640 the error remains outside the
  first visible area by the bottom navigation. Locator visibility did not catch
  that visual limitation. It is recorded under P04/U05, not claimed fixed.
- Fixture bundle after the final source correction:
  `entry-b9a1e8939c2705681f7a203a551ad359.js`.
- Final normal export: PASS, with demo/test auth disabled and auth required.
- All **71/71 explicitly selected signed-out routes PASS** at 390x844; zero
  captured page errors and zero document horizontal overflow. This is not
  authenticated or native route acceptance.
- Final default local master scan: **90/90 PASS**, completed with 34 other stages
  unrun by the runner. Evidence:
  `tmp/master-scan/2026-09-13T22-04-20-727Z-258ced60/results.json`.
  The first full run exposed an obsolete literal implementation guard requiring
  normalization of every persisted language. The guard now requires registry
  resolution for reads and explicit language changes; it does not demand a
  destructive rewrite of other owners. `pnpm implementation:check` passes after
  this correction. The entire final scan was rerun successfully.
  First-run evidence (89 PASS, 1 ERROR):
  `tmp/master-scan/2026-09-13T22-00-50-192Z-dd3bde0f/results.json`.

## Final source and artifact identity

- HEAD remains `69f658380854e2dad909d1345e044c22c5ed9fb8`; changes are uncommitted.
- `lib/settings/localPreferences.ts` SHA256:
  `F72D2562CC3C55342D728748CEC63EE0CBAFFA10F5B311ABD828AEAF7CA8F4AD`.
- Final normal bundle: `entry-d78112193ada4f4a6171f8c878aeb550.js`, 8157643 bytes.
- Bundle SHA256:
  `295526C05D7BF66B75B9CB21CD09C1CFF58CD44D95EE50F95208316582257D9C`.
- Test exports were rerun after tightening the Sorani assertion and after the
  language-mirror correction. The final 18-scenario matrix uses the corrected
  source; earlier exports are not the final candidate.
- Existing Metro 8098/PID 18836 remains untouched; `/welcome` returned HTTP 200.
  It serves development source, not the static artifact recorded above.
- Temporary test port 8094 is closed. Supabase and web API trees have no tracked
  or untracked changes. Whitespace checks and 46 local plan links passed; final
  source and artifact hashes were rechecked after the master run.
- Sentry's existing missing organization/project warning remains open. No
  provider delivery or native acceptance is inferred from a successful export.

## Remaining boundaries

1. Serialization is within one JavaScript module/runtime, not a transaction
   across separate tabs, app processes, devices or storage implementations.
2. Whole-array replacements and full stale snapshots intentionally keep setter
   semantics. Two callers constructing different block lists from the same old
   cache still need an operation-based add/remove contract to preserve both.
   This package does not claim to resolve that caller-level conflict.
3. The helper now rejects corrupt reads. Callers that substitute UI defaults on
   query errors need a separate fail-closed display/access audit. This is not a
   blanket guarantee that every screen hides content on storage failure.
4. No encrypted storage, retention/backup policy, explicit corruption-recovery
   interface, project namespacing or secure-storage migration was introduced.
5. Synthetic activity/private-read transport is next. An isolated actual-source
   probe of `setSyntheticActivityInteraction` requested RSVP=true and supplied an
   empty RPC object. It resolved as enabled=false/count=0 instead of rejecting;
   the account-bound wrapper was not used. No network request was made.
6. Durable private evidence/support recovery, approved Dating/admin polish,
   staging/provider acceptance and native/physical testing remain open.

No backend, SQL, RLS, RPC, admin/provider configuration, real-content write,
native build order, deployment, publication, commit or push was performed.

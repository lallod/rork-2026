# Account deletion worker runbook

Procedure reference only. Work order, approval boundaries and status are governed by
[PLAN.md](../PLAN.md#execution), task A05. This is not a separate execution plan.

Status verified 2026-08-04:

- Migration `202607300004_account_deletion_processor.sql` is applied to Supabase project `eauapgyhgzzasibwfxpp`.
- The queue claim, failure, retry, completion, and metadata paths pass a production-database transaction test with full rollback.
- The Edge Function source exists at `supabase/functions/process-account-deletions/index.ts` and requires Supabase JWT verification.
- The Edge Function is deployed with JWT verification enabled.
- The disposable production proof passed on 2026-08-03: one temporary account, session, profile, push device, media row, and Storage object were removed, while the anonymized completion record remained.
- The secret-protected `kurdlove-account-deletion-daily` schedule is active at `03:17 UTC`.
- The first ordinary scheduled run after activation started at `2026-08-04T03:17:01.147Z` and succeeded at `2026-08-04T03:17:01.359Z`, without a manual trigger or recorded error.
- A 36-hour heartbeat guard reports attention if the daily worker stops succeeding, even when the deletion queue is empty.
- Migration `202608020004_account_deletion_worker_activation.sql` prepares pg_cron, pg_net, non-secret activation proof, and admin schedule visibility.
- `scripts/supabase-activate-account-deletion-worker.cjs` performs deployment, disposable end-to-end verification, and scheduling as one fail-closed operation.
- `pnpm supabase:deletion-worker-status` performs a read-only protected status check. After the first scheduled run is due, add `-- --require-post-activation-run` to require ordinary post-activation heartbeat evidence.

## Security boundary

The worker accepts only:

1. A valid Supabase JWT plus the server-side `ACCOUNT_DELETION_WORKER_SECRET`, or
2. A valid active `super_admin` session, including MFA when `ADMIN_REQUIRE_MFA=true`.

The worker secret must contain at least 32 random characters. Never place the secret, a service-role key, or a personal Supabase access token in Git, app configuration, an `EXPO_PUBLIC_` variable, documentation values, or chat.

## Deployment

Check the current activation plan without changing production:

```powershell
pnpm supabase:target:activate-deletion-worker
```

Only if deployment or the schedule must be rebuilt, activate against the explicitly confirmed target:

```powershell
$env:SUPABASE_TARGET_CONFIRM='eauapgyhgzzasibwfxpp'
pnpm supabase:target:activate-deletion-worker -- --apply
```

The activation script generates or reuses a private worker secret, sends it through a temporary restricted env file, deploys without `--no-verify-jwt`, and never prints the secret. It stores scheduler values in Supabase Vault only after the disposable deletion test succeeds.

## Verification before scheduling

The activation script automatically:

1. Creates a disposable `qa.invalid` Auth identity and active profile.
2. Uploads a disposable PNG to private `profile-photos` storage and registers its media row.
3. Signs in as that ordinary member and invokes the same `delete-account-soft` Edge Function used by the app.
4. Confirms immediate profile closure, public invisibility, push-device disablement, a `self_service` queue record, global session revocation, and rejection of the old refresh token.
5. Moves only the disposable queue row past its 30-day grace period and invokes the worker with `limit=1`.
6. Queries Auth, profiles, media metadata, push devices, and physical Storage separately to prove that no subject residue remains.
7. Confirms the anonymized queue result and success heartbeat remain.
8. Stores a non-secret activation proof for admin.
9. Enables the daily schedule only after every check passes.

`pnpm supabase:deletion-worker-check` is part of `pnpm app:check`. It prevents the activation proof from bypassing the self-service deletion path, assuming cascade cleanup without querying residue, disabling JWT verification, or omitting the worker heartbeat and schedule checks.

The rolled-back queue smoke separately verifies legal-hold exclusion, failure counting, retry, completion, and metadata behavior.

## Schedule

The activation script installs `kurdlove-account-deletion-daily` at `03:17 UTC` only after the disposable end-to-end verification passes. Scheduler authorization and the worker secret are read from Supabase Vault at runtime, not embedded in the cron command. Admin shows activation proof, schedule state, queue state, and heartbeat under `Ops Status > Data governance`.

Read the current non-secret operator status without changing production:

```powershell
pnpm supabase:deletion-worker-status
```

After the first ordinary run is due, require post-activation proof:

```powershell
pnpm supabase:deletion-worker-status -- --require-post-activation-run
```

This strict check passed on 2026-08-04. Ongoing monitoring is owned by the 36-hour heartbeat guard in admin; operators can rerun the same read-only command at any time.

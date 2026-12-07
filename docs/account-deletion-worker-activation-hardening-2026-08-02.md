# Account Deletion Worker Activation Hardening

Verified: 2026-08-02

## Finding

The activation script previously created its disposable deletion queue row directly in PostgreSQL. That proved the permanent worker in isolation, but it did not prove the user's real `delete-account-soft` path. Its final result also reported profile and media deletion without independently querying those rows after Auth deletion.

## Fix

The fail-closed activation now:

1. Creates an ordinary disposable Auth identity, profile, private Storage object, registered media row, and push device.
2. Signs in as the disposable member through Supabase Auth.
3. Invokes the deployed `delete-account-soft` function with that member session.
4. Verifies immediate profile closure, public invisibility, push-device disablement, a `self_service` queue record, global session revocation, and rejection of the old refresh token.
5. Moves only that disposable request past the processing grace period.
6. Invokes the permanent deletion worker with `limit=1`.
7. Independently verifies that the Auth identity, profile, media metadata, push device, and physical Storage object are gone.
8. Verifies that the anonymized completed queue row and success heartbeat remain.
9. Creates the daily Vault-backed schedule only after every check passes.

The activation still deploys with JWT verification enabled. Worker and scheduler secrets remain in Windows Credential Manager, a temporary restricted env file during deploy, Supabase Edge secrets, and Supabase Vault. Secret values are never printed or committed.

## Automated Evidence

- `pnpm supabase:deletion-worker-check`: passed.
- `pnpm supabase:target:deletion-queue-smoke`: passed with rollback for claim, failure, retry, completion, and metadata.
- `pnpm app:check`: passed, including 242 package scripts, active app/admin integrity, production admin build, Expo TypeScript, and Expo lint.

## Live Activation Status

Verified 2026-08-04 against `eauapgyhgzzasibwfxpp`: the worker is deployed, the disposable proof passed with zero failures, and the Vault-backed daily schedule is active at `03:17 UTC`. The proof independently confirmed removal of Auth, profile, media metadata, push device, and physical Storage data, plus session revocation and an anonymized completed queue record.

The first ordinary scheduled run started at `2026-08-04T03:17:01.147Z` and succeeded at `2026-08-04T03:17:01.359Z`, without a manual trigger or recorded error. The strict post-activation status gate passed, the admin launch task is complete, and the 36-hour heartbeat guard owns ongoing monitoring.

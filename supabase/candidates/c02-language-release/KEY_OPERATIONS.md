# Private language producer key operations

This procedure belongs to C02 in `PLAN.md`; it is not another plan or an
authorization to provision a real key. The candidate is not installed in staging.
The app, browser, ordinary administrator session and release runtime must never
receive a database-owner connection or permission to call `manage_key`.

## Provisioning boundary

Install `apiKeys.sql` only in the separately reviewed staging transaction after
the existing release/API candidates and before any producer key exists. The
installer refuses another database role/project binding or pre-existing keys.
It creates no key, LOGIN role, exposed RPC grant or enabled release scope.

The private operator helper requires one dedicated certificate-verified TLS
connection to the approved staging database. A caller-supplied client is a trusted
operator dependency, not proof of correct host or certificate verification.
Do not use a shared pool, browser SQL console, query tracer, shell argument,
environment variable or terminal output to transport the secret.

Before sending secret parameters, confirm the provider/driver/proxy logging
policy and apply the reviewed settings only to that dedicated maintenance
session. The helper requires `log_statement=none`,
`log_min_error_statement=panic`, both parameter-log lengths `0`, and
`pgaudit.log_parameter=off`. It does not modify global settings or grant itself
the right to change logging. The database's explicit key-event history remains.
Provider logs, tracing agents, crash/heap dumps and managed secret storage still
need hosted acceptance. SQL placeholders alone do not suppress parameter logs.
See [PostgreSQL logging controls](https://www.postgresql.org/docs/current/runtime-config-logging.html).

## Stage and activate

1. Read the current scope and non-secret key metadata from the private database.
   Use an immutable request ID, expected active key ID (or `null`) and a fixed
   reason code. Keep release/delivery gates in their approved state.
2. Generate a fresh 32-byte key using `generateLanguageProducerKey`. Retain it only
   in the reviewed private secret channel. The caller owns and clears its buffer;
   the maintenance helper clears its own copy. Do not persist it in Git or reports.
3. Call the private helper with `stage`. Confirm a disabled `staged` key and its
   immutable event. Failed or unconfirmed requests must not be replaced by a new
   request ID: reconcile through the exact original request and parameters.
4. Supply the staged key only to the reviewed private runtime secret mechanism.
   Stop/drain the old runtime before `activate` for a controlled interruption.
   Never put the owner connection in the runtime; it continues to use only the
   fixed RPCs, a public project key and the original member bearer token.
5. Call `activate` with the observed old active ID. The transaction disables and
   scrubs the old row, activates the staged replacement, and records one event.
   There is at most one active key per scope. Start only the reviewed replacement
   runtime and verify the intended fixed API path and denied old-key request.

## Revocation and uncertain results

`revoke` disables a staged or active key without changing language content,
release heads, member sessions, provider MFA or scope gates. The scope lock waits
for already-admitted verifier transactions. Once revocation commits, subsequent
verification refuses that key. It does not retroactively cancel a completed
transaction or erase previously returned data.

The same request ID and intent returns the original historical receipt, including
after later rotation. A receipt is not a current-state query and must not be used
as proof that an old key is still active. Read the current non-secret metadata
before making a dependent change. A changed intent conflicts; no automatic retry
or rollback is inferred from a lost response.

Revoked IDs and previously used key material cannot be reused. Restore service
with fresh key material, not by re-enabling a retired row. For a runtime rollback,
bind the previously accepted runtime to a fresh key after review. For a language
content rollback, use the existing recorded release rollback, not this procedure.

Scrubbing zeros the retired row while keeping its fingerprint and event history.
It is not secure erasure from WAL, backups, provider storage, logs or other memory
copies. Remove retired values from the hosted secret store under its own reviewed
retention procedure. Do not delete history or widen runtime privileges to recover.

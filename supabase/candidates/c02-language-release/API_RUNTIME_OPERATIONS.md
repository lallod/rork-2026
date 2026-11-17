# C02 fixed-API runtime procedure

This is an inactive operational procedure, not a second project plan or a
deployment approval. `PLAN.md` remains authoritative. The app delivery gate,
staging installation, scopes, keys and language publication stay unchanged.

## Process Boundary

`apiRuntimeEntry.ts` starts only the fixed language release API, on
`127.0.0.1:<explicit port>`. It imports no SQL driver or key-maintenance module.
There is no database owner, service key, generic SQL endpoint or app-delivery
fallback. The older SQL runtime remains a separate, guarded candidate.

The configuration has exactly these fields:

- `format`: `kurdlove.language-api-runtime.v1`
- `projectRef`: the existing staging project `jajzwkfwuoxkvisvznet`
- `releaseEnabled`: an explicit boolean, initially `false`
- `apiOrigin`, `adminOrigin`: separately reviewed exact HTTPS origins
- `publicKey`: empty while disabled; a project-bound anon key when enabled
- `port`: an explicit unoccupied port from 1024 to 65535
- `build`: the approved build contract, including source hash and source texts
- `producerKeyId`: `null` while disabled, otherwise the reviewed active key ID

There is no secret field or delivery switch. `/healthz` reports listener
liveness and enabled/disabled mode only, not key validity, database readiness,
hosted acceptance or app language readiness. Importing a module starts nothing.

## Secret Input and Process Setup

1. Use a dedicated unprivileged service identity and a clean, explicitly
   constructed environment. Do not reuse the admin shell or its credentials.
2. Verify the package manifest and the exact reviewed config before launch.
   Keep both read-only to the service identity. No dynamic loaders or agents.
3. The staging Linux supervisor must use a maintained Node version supporting
   `--disable-sigusr1` (stable in Node 22.20 / 24.8 or later in those lines).
   The required enabled-process flags are `--max-old-space-size=512` and
   `--disable-sigusr1`. `--report-exclude-env` is also allowed. Other Node
   flags, inspector sessions and known debugging/tracing/TLS-override or
   credential environment variables are refused before secret input.
4. The reviewed supervisor/secret store passes exactly 32 raw bytes over an
   anonymous private stdin pipe and immediately closes its write end. No
   trailing newline, JSON, hex or base64. A terminal, short/long/zero key,
   text-decoded input, early disconnect or five-second timeout is rejected.
5. Do not put the key in argv, JSON config, environment variables, a shell
   pipeline expression, a SQL console, a log or a committed file. The module
   accepts pipe bytes; it does not establish or certify the upstream store.
6. Startup clears its own input copy after the API clones it. API shutdown
   clears its key copy and active request copies. The supervisor owns and
   clears its source buffer. This is not a claim of secure erasure from V8,
   swap, snapshots, kernel pipe buffers, backups or crash dumps.

On Windows the SIGUSR1 flag is not required by the entrypoint; local Windows
tests do not validate Linux supervisor hardening. A runtime self-check cannot
defend against its OS owner or code preloaded before entrypoint execution.

## Limits and HTTPS Proxy

- One admitted release POST at a time per process; excess requests get 429.
  No implicit queue, retry or duplicated command. Health and preflight are
  available while that single release slot is occupied.
- The existing transport retains 16 overall requests, 64 connections,
  16 KiB headers and 32 requests per socket. Public API responses are bounded
  at 64 KiB. Public input retains 8 KiB commands/state and 10 MiB evidence.
- Existing upstream RPC limits remain 14 MiB evidence requests, 16 MiB commit
  requests and 52 MiB read responses. Online Auth and RPC deadlines remain.
- The supervisor must enforce a separate reviewed OS/container memory limit
  and disable core/heap dumps and swap for secrets. A 512 MiB V8 heap limit
  is not an RSS or total-memory limit. Multi-replica capacity is not accepted.
- The HTTPS proxy must preserve the configured Host, stream uploads without
  request-body logging, pass Authorization/Origin, disable caching, tracing
  and retries, and restrict egress to the existing staging Auth/PostgREST.
  Do not add an alternate origin, permissive certificate setting or proxy
  bypass. Exact proxy body, time and memory limits require hosted acceptance.

Normal CLI output contains only fixed lifecycle messages. Tests cover masking
of application/startup errors, not provider logs, supervisor capture, TLS
termination, native fatal errors or snapshots. Verify these separately before
sending a real producer key or member request.

## Stop and Runtime Rollback

1. Close admission at the reviewed proxy before a runtime replacement.
2. Send SIGTERM. New requests stop. Existing work may finish for five seconds;
   remaining requests, online Auth and RPCs are then cancelled and sockets
   closed. Reconcile an uncertain commit by its existing request ID. Do not
   blindly retry or assume cancellation undoes a completed database commit.
3. Restore the previous immutable runtime and its matching reviewed config,
   or start a disabled config. If key rotation already retired the old key,
   provision a fresh key through `KEY_OPERATIONS.md`; never resurrect it.
4. Confirm disabled liveness or re-run the scoped hosted acceptance before
   opening admission. Runtime rollback does not alter approved language
   content/history. Use the existing content rollback command for that.

The generated local package contains no config, key, environment file,
installation SQL, service account, proxy setup or activation step. It cannot
by itself complete the separate reversible staging deployment package.

## Evidence Boundary

The local runtime checks use real loopback HTTP and real child processes with
synthetic Auth/RPC responses and ephemeral keys. They include the current
4,478-source build contract and one 10 MiB upload, not a hosted full activation
benchmark. The older runtime has a targeted regression check because its
HTTP implementation was extracted without changing its default policy.
The actual PostgREST and private key-lifecycle tests are not repeated.

Node reference checked 22 October 2026:
[Command-line options](https://nodejs.org/api/cli.html#--disable-sigusr1).

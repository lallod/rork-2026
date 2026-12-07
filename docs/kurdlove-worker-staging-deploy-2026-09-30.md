# A06/C05/H03: two-worker staging deployment and access retest

Date: 30 September 2026 (Europe/Oslo). Evidence under [PLAN.md](../PLAN.md).

## Authorized and delivered scope

The owner's "Neste" followed the explicit request to update only the two tested
workers in staging and retest access, without starting deletion or schedules.

Only `process-account-deletions` and `process-media-deletions` were deployed to
`jajzwkfwuoxkvisvznet`, using explicit function names and project reference.
Both changed from version 1 to **version 2**, remain ACTIVE and retain
`verify_jwt: true`. No pruning or JWT-verification override was used.

All eight candidate-manifest files still matched the locally tested candidate;
shared Supabase/CORS dependencies matched their previous evidence hashes.
The exact worker SHA-256 values are:

- Account: `eb9b8665738f193a9f3b98e7d7285e10647346e155e47ad2f45d5e1a7505e3fb`
- Media: `88f56c1a54d2096db0a6c109736b4c3163590dcc7524bb33791a27d9dd0516d1`

Independent, isolated downloads of both newly deployed workers matched all six
entry/shared source files byte-for-byte. Full before/after function inventories
show the other **20 functions unchanged**. This is source/config evidence, not
proof of remote dependency bytes or successful worker processing.

## Actual access retest

Run `ca63a2d5-5693-4435-88cf-e79261ae5e83`: **15/15 checks passed**.
The existing probe safety suite also passed **6/6**.

Each deployed worker rejected missing authorization, invalid JWT and anonymous
project-key requests with 401. Real ordinary AAL1 member requests, both without
and with a deliberately invalid worker secret, returned 403 with the expected
super-admin denial. Ten worker requests plus four fixture Auth lifecycle requests
were made; no privileged worker request was sent.

The one ordinary fixture account was removed. Its Auth user, sessions, profile,
media assets, photos and legal-consent residue were independently checked: zero.
No extra administrator, real worker secret, administrator session or MFA reset
was used.

The test's fixture-present before/after comparison passed. A separate read-only
comparison from **before deployment to after retest/cleanup** also passed:
`3dba84684a31583dfd9f49330223757d06893cc1ba50e4cfb8820a446745d468`.
Protected schema/data/admin/MFA/flags, queues, activations, heartbeat records and
schedule metadata remained unchanged. Current contract: 191 migrations.

## What this does not claim

- Deployment and negative access retest are complete; no further deployment or
  negative retest is pending for this exact two-worker candidate.
- The corrected heartbeat behavior has local 25/25 source-execution proof plus
  12/12 deletion regressions from the previous delivery. Successful live heartbeat
  recording, privileged worker execution and scheduled processing are **not**
  proven by denial tests or deployment alone.
- Fresh metadata still shows zero cron jobs, zero account/media heartbeat rows,
  zero passed account-worker activation records and zero due account deletions.
  The six retention policies remain drafts under H01.
- Successful deletion, scheduler activation, flags, retention, alarm delivery,
  administrator/MFA acceptance and isolated restore remain separate boundaries
  under C03/C05/H01/H08. None was authorized by this deployment approval.
- Production was not targeted. No SQL migration, secret update, schedule, feature
  flag or application release was performed. No commit or push was made.

Next work selection remains governed by PLAN.md: reconcile the remaining A06
Storage/server coverage with existing evidence, without repeating completed tests
or starting an unapproved deletion job.

## Evidence

- [Verified candidate](verification/c05-worker-deploy-2026-09-30/candidate.json)
- [Before function inventory](verification/c05-worker-deploy-2026-09-30/before-functions.json)
- [Deployment result](verification/c05-worker-deploy-2026-09-30/deployment-output.txt)
- [After function inventory](verification/c05-worker-deploy-2026-09-30/after-functions.json)
- [Version, JWT and source comparison](verification/c05-worker-deploy-2026-09-30/deployment-verification.json)
- [Actual HTTP retest and cleanup](verification/c05-worker-deploy-2026-09-30/http-results.json)
- [Probe safety](verification/c05-worker-deploy-2026-09-30/probe-safety.tap)
- [Before protected state](verification/c05-worker-deploy-2026-09-30/before-state.json)
- [After protected state](verification/c05-worker-deploy-2026-09-30/after-state.json)
- [Local correction and behavior tests](kurdlove-worker-heartbeat-2026-09-30.md)

<a id="c05-operational-preflight-10-october-2026"></a>
## Operational Preflight, 10 October 2026

The owner explicitly deferred the blocked C03 second-tab login and requested
the next independent task. This is the existing C05 remainder, not another scan
or a new plan. Earlier worker deployment and access evidence remains delivered.

Two legacy operator tools disabled database certificate verification:
`supabase-account-deletion-worker-status.cjs` and
`supabase-target-backup-restore-drill.cjs`. Both now reuse the existing validated
connection helper's TLS configuration. A configured CA file is loaded explicitly;
without one, normal system trust is used. There is no insecure fallback. Invalid
host/project syntax or an unreadable CA fails before credential access. Existing
status read-only and temporary restore/rollback behavior is unchanged.

[Twelve focused source-execution checks](verification/c05-operational-preflight-2026-10-10/connection-checks.tap)
pass, including controls with the former TLS bypass restored in memory, failure
rollback/connection closure, and proof that the temporary-copy report still marks
external restore as pending. These use database/keyring mocks, not a malicious
live server. The normal `pnpm supabase:deletion-worker-check` includes these checks
and passes together with the unchanged 12 deletion and 25 heartbeat regressions.
The initial `node --test` launcher could not spawn in the sandbox; direct execution
of the same Node test suite succeeded. No test was disabled.

The actual staging connection succeeded with certificate verification and the
existing CA. [Read-only metadata](verification/c05-operational-preflight-2026-10-10/readback.json)
confirms the bound staging project, transaction read-only mode, and:

| Item | Observed |
| --- | --- |
| Existing administrators | 1 |
| Scheduled jobs / active schedules | 0 / 0 |
| Activation records / passed activations | 0 / 0 |
| Account/media worker heartbeat records | 0 / 0 |
| Due account/media deletion requests | 0 / 0 |
| Account queue | 5 historical completed records; no active requests |
| Media queue | Empty |
| Media cleanup enabled / production-ready | false / false |
| Retention policies | 6 drafts; none activated |

The corrected [protected status CLI](verification/c05-operational-preflight-2026-10-10/worker-status.json)
also connected successfully and deliberately returned exit 1: activation proof,
schedule and a successful post-activation run are absent. That is an operational
blocker, not a failed connection or a reason to redeploy the already verified
workers. Its temporary database admin-claim context is **not** a new browser/Auth
login or C03 acceptance. Missing heartbeats must not be read as healthy merely
because the existing `heartbeatStale` field is false for an absent row.

No worker endpoint was invoked, no new heartbeat written, and no schedule, flag,
retention rule, account, role, MFA or production setting was changed. The restore
tool was tested locally only, not run against staging. No restore, alert delivery,
Sentry symbolication or live successful deletion is claimed. No publication or
commit/push was performed. [Source hashes](verification/c05-operational-preflight-2026-10-10/sources.json)
bind this evidence to the two corrected tools and their existing helper/tests.

The remaining C05/H08 acceptance is unchanged: a bounded worker/heartbeat exercise
with identified disposable data, real alert delivery to a named operator, and a
provider backup restored into a separately identified non-production destination
with measured recovery/rollback. The existing workers have no dry-run option;
an empty queue now is not permission to call an unrestricted deleting endpoint
later. Operator/alert destination and restore destination must be established;
do not activate automatic processing or draft retention to make status green.

<a id="c05-provider-prerequisites-10-october-2026"></a>
## Provider And Execution Boundaries, 10 October 2026

The next C05 step inspected actual provider access and existing execution tools,
not another application scan. [Recorded observations](verification/c05-provider-prerequisites-2026-10-10/readback.json)
confirm the following without changing live settings:

- The authenticated Supabase dashboard identifies **kurdlove-staging**, project
  `jajzwkfwuoxkvisvznet`. The organization happens to be named KurdLove Production;
  this is not a change of the targeted project.
- Its Scheduled backups view states that the Free plan does not include project
  backups. Restore to new project requires Pro or above plus physical backups.
  No upgrade, new project, backup download or restore was initiated.
- Sentry opens its sign-in form. No organization/project is visible, no credential
  was entered, and no account was created. This does not prove that the owner has
  no Sentry account or that every other environment lacks configuration.
- The legacy activation tool's `--apply` flow sets a worker secret, redeploys the
  endpoint, creates and deletes a fixture, and enables the daily schedule. It is
  not a test-only command. Its worker request carries only `limit: 1`, not an
  allowlisted fixture identity. It was inspected, not executed or modified.
- The existing bounded A05 source probe validates its own claim and outbound
  mutations but captures heartbeat locally. Its prior proof remains valid; running
  it again would not establish hosted-worker heartbeat acceptance.

[Supabase's backup documentation](https://supabase.com/docs/guides/platform/backups)
supports manual logical exports for Free projects. Database backups contain
Storage metadata, not the image/attachment bytes. Therefore an upgrade is not
assumed mandatory, and a database-only restore must not be labeled complete media
recovery. The [manual restore procedure](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)
also requires attention to managed-schema customizations, migration history and
environment-specific configuration. These are procedures, not new task IDs.

The owner has been asked for the alarm recipient/contact, Sentry access or account
status, and the backup route. Recovery objectives and an isolated destination
remain H08 decisions. A manual encrypted route is an available option, not already
implemented or exercised; a local rehearsal does not prove off-device recovery.

**This prerequisite check is delivered, but no live job, received alert,
symbolicated event or isolated restore passed in this turn.** C03 login remains
deferred by the owner. Existing C05 deployment/TLS/local regression evidence is
preserved. Next is to resolve these concrete inputs and constrain the job exercise
to disposable data in an isolated destination; do not use the legacy all-in-one
activation command, invent a recipient, purchase a subscription, or restart a
full scan to fill the gap.

**Owner decision later in the same turn:** manual encrypted backup and isolated
testing, without a new subscription. The paid upgrade is not selected. This
resolves the route decision only, not media coverage, key/off-device custody,
recovery objectives or actual restore acceptance. Subsequent export/restore
evidence must remain separate from the read-only provider observations above.

<a id="c05-encrypted-backup-10-october-2026"></a>
## Encrypted Staging Database Backup, 10 October 2026

Following the owner's explicit choice, a read-only manual logical backup was
captured from staging, without any plan upgrade. The [export receipt](verification/c05-encrypted-backup-2026-10-10/jajzwkfwuoxkvisvznet-dfb0d3dd-2203-45ff-b194-4c5e43a48e59.json)
identifies the capture at **2026-10-10 00:24:37.822 UTC**, PostgreSQL 17.6,
verified TLS, one existing administrator, no cron jobs and six Storage objects.
PostgreSQL 17.11 tools created a custom-format database archive and a separate
role-definition export without role passwords. Global roles do not share the
database's exported transaction snapshot; provider configuration and root
encryption keys are not included.

Only the authenticated AES-256-GCM envelope was written under the existing
Git-ignored `.local/state/c05-backups` directory. Its random 256-bit key is in
Windows Credential Manager under service `kurdlove-encrypted-backup` and the
receipt's backup ID, not in the file, command arguments, report or repository.
The encrypted envelope is 4,522,313 bytes; the enclosed database archive is
3,371,148 bytes. These files remain on the PC: this is not off-device disaster
recovery and does not protect against losing both PC and key store.

[Independent offline readback](verification/c05-encrypted-backup-2026-10-10/offline-readback.json)
reopened the saved envelope, verified its hash and authenticated decryption, and
read the entire native archive without a database connection. It found **166
table-data COPY entries**, including all **108 public tables**, 27 Auth tables,
eight Storage tables, migration history and the private application schemas.
This confirms readable archive coverage, not that those rows have been restored
successfully into another database. Wrong-key and modified-envelope checks fail
closed. No plaintext archive or extracted SQL file was written.

The first native archive check stopped on the list-only stdin path. The later
offline control reproduced exit 0 plus an **EOF** process error with no stderr:
the list reader closes before consuming all archive bytes. The implementation
now extracts the entire archive to memory, without executing SQL, instead of
accepting this partial reader as proof. A subsequent diagnostic attempt had an
empty error buffer; it stopped before saving a diagnostic or backup. That error
path now uses the process diagnostic when stderr is empty. The successful export
receipt initially reported zero data entries because its counter did not handle
Windows CRLF. The counter is corrected, the original receipt is preserved, and
the independent readback supplies the correct count without re-exporting or
modifying the encrypted backup.

[Twenty-five focused checks](verification/c05-encrypted-backup-2026-10-10/checks.tap)
cover binary roundtrip, unique nonces, wrong keys, modified header/nonce/tag/data,
truncation, extra bytes, staging confirmation, certificate/read-only settings,
and actual CLI source execution with isolated filesystem/keyring/process/database
fixtures. Negative cases include wrong project/admin count, existing schedules,
command failure or warning, omitted required coverage, role-password output,
failed key readback/disk write, missing Git exclusion, modified saved bytes and
different offline extraction results. The first expanded fixture lacked the
database event method and used cross-realm objects; those fixture-only failures
were fixed before the passing run, without weakening production checks.

**Remaining under the same C05/H08:** six Storage files' actual bytes, a compatible
isolated recovery destination, actual data/ownership/access-rule restoration and
measured timing, separately available encrypted copy/key custody, owner recovery
objectives and operational alerts/worker acceptance. The existing Windows native
test runtime has PostGIS but no pg_cron, pg_net or supabase_vault extensions;
silently omitting these is not full Supabase restore acceptance. WSL lists an
existing kali-linux distribution; it was not started, configured or selected as
the recovery target. No new subscription, container or project was created.

No remote mutations, worker calls, schedules, flags, retention, account changes,
provider MFA changes, app/admin publication, production access or commit/push
occurred. The C03 sign-in remains deferred. Preserve this database archive and
continue with its missing media/recovery evidence, not another full scan/export.

<a id="c05-storage-backup-10-october-2026"></a>
## Encrypted Storage Companion, 10 October 2026

The next C05/H08 step preserved the existing database archive and backed up the
actual bytes of **all six Storage objects**, totaling **2,859,868 bytes**. The
[file-backup receipt](verification/c05-encrypted-backup-2026-10-10/jajzwkfwuoxkvisvznet-storage-a02ef7fa-025d-49f1-b375-b9772ccc2d5d.json)
binds its separate authenticated envelope to database backup
`jajzwkfwuoxkvisvznet-dfb0d3dd-2203-45ff-b194-4c5e43a48e59` and its original hash.
Downloads ran from 00:38:40 to 00:38:44 UTC; the database snapshot remains
00:24:37.822 UTC. No new database export was made.

The encrypted companion is **3,823,533 bytes**, stored in the same Git-ignored
private backup directory. Its SHA-256 is
`be3c0864efebc8b28aab65bc35e5663de459c76d9fbb62b8010e685ccebbeed3`.
It has a separate random 256-bit key in Windows Credential Manager under
`kurdlove-encrypted-backup`, keyed by the receipt's storage backup ID. The manifest
includes exact original bucket/object rows, ownership, paths and versions, file
bytes and per-file hashes, all inside AES-256-GCM encryption. None of that private
content was written as plaintext or included in public evidence.

All archived bucket/object metadata matched live staging both before and after
the reads in verified-TLS, read-only transactions. The same existing admin count
of one and zero scheduled jobs were confirmed. Each download was a GET to the
fixed staging origin, with redirect rejection, conditional ETag and expected
size/content-type checks. All six single-part ETags matched actual file MD5;
separate SHA-256 hashes were recorded and checked. This is verified agreement
across two capture times, **not an atomic cross-service snapshot**.

[Independent offline readback](verification/c05-encrypted-backup-2026-10-10/storage-offline-readback.json)
reopened both saved artifacts in another process, checked their envelope hashes,
fully extracted the native database archive to memory, compared exact Storage
metadata and verified all six decoded file sizes, SHA-256 hashes and source
ETags. Wrong keys and modified files were rejected. No network or new export
was used for that check. [33 focused checks](verification/c05-encrypted-backup-2026-10-10/storage-checks.tap)
cover COPY decoding, path and project restrictions, type/version/size bounds,
download failures, content drift, missing/extra bytes, metadata changes before
and after download, encryption/key/disk failures, TLS protection and actual CLI
source execution with isolated dependencies. The post-export TLS-environment
guard was tested in those final checks; it did not require recapturing the files.

Earlier attempts stopped safely and are not counted as successful backups: the
initial native offline command was denied by the sandbox; the storage wrapper
first expected an archive hash in the historical public receipt rather than its
authenticated encrypted payload. That format assumption was corrected without
altering the old receipt. The first live metadata comparison then rejected
PostgreSQL's `true/false` text-cast representation versus COPY's `t/f` values.
The read-only projection now uses the matching boolean representation. Only the
subsequent complete capture and independent readback are accepted. No source
rows were edited to force agreement. [PostgreSQL's COPY format](https://www.postgresql.org/docs/17/sql-copy.html)
and the installed Supabase Storage client's untransformed download route informed
this bounded reader; the [official download reference](https://supabase.com/docs/reference/javascript/storage-from-download)
documents the underlying read operation.

The [restore environment check](verification/c05-encrypted-backup-2026-10-10/restore-environment.json)
found a concrete host prerequisite: the existing WSL2 `kali-linux` registration
is stopped, and a read-only launch attempt fails because the registered base
directory and virtual disk are missing. `--version` is not supported by this
installed WSL command. No Docker Desktop/Podman binary was found in the checked
standard locations; this is not an exhaustive software inventory. The Windows
PostgreSQL runtime still lacks pg_cron, pg_net and supabase_vault. No old Linux
registration was removed/repaired and no runtime was installed. Therefore
**no full database/Storage restore, access-rule acceptance or recovery timing is
claimed**. Offline decryption is not that acceptance.

**Current remainder in the same C05/H08:** establish a compatible disposable
restore environment, contain outbound jobs/credentials before executing SQL,
restore database plus media and verify ownership/access with measured timing;
establish separate off-device copy and key custody; resolve the already requested
Sentry access, named alarm recipient and recovery objectives, then finish bounded
hosted worker/heartbeat, alert and rollback acceptance. The six file bytes are
no longer missing. C03 login remains deferred. No app/admin code, accounts,
roles, MFA, schedules, retention, production, subscription, publishing or
commit/push was changed.

<a id="c05-recovery-runtime-10-october-2026"></a>
## Isolated Recovery Runtime, 10 October 2026

The compatible local runtime prerequisite is now delivered under the same C05/H08.
The earlier missing `kali-linux` virtual disk remains untouched; it is still the
default registered distribution. A separate **KurdLove-C05-Recovery** WSL2
distribution was imported into the ignored `.local/state/c05-recovery-runtime`
directory. This is an intentional local system installation, not a change to the
mobile app, hosted admin, Supabase project or production environment.

The [official Ubuntu 22.04 WSL image](https://cloud-images.ubuntu.com/wsl/jammy/current/)
was downloaded over HTTPS and verified against its published SHA-256:
`1483cc5c1dce13064f774834cbffdff226559fd522a67a381a8ea77d63fb4109`.
The separate import follows [Microsoft's custom distribution procedure](https://learn.microsoft.com/en-us/windows/wsl/use-custom-distro).
The first import stopped because the new empty target inherited NTFS compression;
only that empty target's compression was cleared before the successful import.
No existing virtual disk or registration was removed or repaired.

Docker was installed from the signed Ubuntu repositories inside the new
distribution. Automatic Docker/containerd service startup was disabled. Windows
drive automount and Windows executable interop are disabled for this distribution;
WSL's three known read-only system shares remain allowed. The engine uses only a
Unix socket, with no bridge, packet forwarding or container logging. No host port,
Windows drive, engine socket, persistent data volume or privileged capability is
passed into the probe container. The existing WSL kernel remains
`5.10.102.1-microsoft-standard-WSL2`; no global WSL upgrade was performed.

The first official Supabase image, `17.6.1.136`, started in isolation but had
pg_net 0.20.3 rather than the archived 0.20.4. That [non-accepted compatibility result](verification/c05-recovery-runtime-2026-10-10/0d9f732c-a208-4192-a66d-448f7cc4ac30.json)
is preserved. The newer [official package definition](https://github.com/supabase/postgres/blob/17.6.1.178/nix/ext/versions.json)
identified the required version. The accepted image is `supabase/postgres:17.6.1.178`,
pinned to digest `sha256:c282d393ae56fd165b7ada2ddbac55e582a601b86f3840aa2bbc112e43d3a570`.
No extension was omitted or silently downgraded to obtain acceptance.

The [final native preflight receipt](verification/c05-recovery-runtime-2026-10-10/bb08df60-2f09-49dd-83e0-742581adcf9b.json)
records PostgreSQL 17.6 and all eight required extensions actually installed at
the archived versions: pg_cron 1.6.4, pg_net 0.20.4, pg_stat_statements 1.11,
pgcrypto 1.3, plpgsql 1.0, postgis 3.3.7, supabase_vault 0.3.1 and uuid-ossp 1.1.
The database has no TCP listener and cron job launching is disabled. The
unprivileged container has no network, no external routes, zero effective
capabilities, seccomp filtering and no-new-privileges. A bounded outbound
connection attempt failed. Kernel-created tunnel interfaces were verified down,
not mistaken for working external connectivity. The database and temporary
archive live on tmpfs; limits are 1 GiB memory with no extra container swap,
256 processes and two CPUs.

An **artificial two-row dataset**, not a KurdLove backup, was exported to a native
archive and restored into a second empty database. Exact bytes/counts, table
owner and RLS were preserved; the synthetic reader saw only its allowed row and
could not write. Foreign-key and check violations were rejected after restore.
Spatial, hashing and UUID smoke checks also passed. This does not prove managed
Auth/Storage behavior, Vault secret recovery, source roles or app-level access.

[11 focused guard tests](verification/c05-recovery-runtime-2026-10-10/guards.tap)
reject Windows drives, unknown/writable/substituted system shares, nested unsafe
mounts and missing explicit check arguments. Initial overly broad assertions for
WSL system shares and dormant kernel tunnels were corrected before acceptance;
no backup was opened during those diagnostics. The sandbox rejected the Node
test runner's child-process mode; direct execution of the same test module passed.
All disposable probe containers were removed and only the new distribution was
terminated. Both original encrypted backup hashes are unchanged, as recorded in
the [final state](verification/c05-recovery-runtime-2026-10-10/final-state.json).

**Current remainder:** use the preserved encrypted database and six-file companion
for actual isolated recovery, verify source rows/roles/ownership/access and media
contents, measure recovery time and point age, and establish separately protected
off-device copy/key custody. No backup or key was loaded into Linux in this step.
Container tmpfs alone is not a guarantee against Windows host paging; resolve the
private recovery workspace/key-handling boundary before loading real data. The
fixture result is not full recovery, an RTO commitment or off-device acceptance.
Sentry access, named recipient/objectives and bounded hosted worker/heartbeat,
alert and rollback acceptance remain in C05/H08. C03 login stays deferred. No
production access, remote write, account/MFA change, schedule/retention activation,
subscription, publication, commit/push or new full scan occurred.

<a id="c05-recovery-host-boundary-10-october-2026"></a>
## Private Recovery Host Boundary, 10 October 2026

The next step attempted the already named host-paging prerequisite before opening
either private backup. **Actual database/media restoration has not started.**
The delivered Linux runtime, eight installed extensions and synthetic restore
remain accepted; no new installation or repeat full scan is required.

Read-only Windows checks found an active `C:\pagefile.sys` (5,632 MiB allocated,
165 MiB in use at inspection) and `EncryptPagingFile = 0`. This means dedicated
page-file encryption is disabled; it does **not** establish whether the underlying
disk is encrypted. `manage-bde -status C:` was denied for lack of elevated Windows
rights. A single normal `RunAs` request for a read-only encryption-status query
ended with Windows reporting that the operation was cancelled. It was not retried,
and no elevated helper result was produced. This is a local Windows prerequisite,
not a Supabase permission failure, another C03 sign-in attempt or an app defect.

The reusable `scripts/c05-recovery-host-protection.ps1` only invokes the provider's
`GetProtectionStatus` and `GetConversionStatus` methods and writes a small local
status receipt. It never lists recovery protectors/keys or changes encryption,
paging, permissions, services or restart state. An unelevated run recorded a
sanitized `CimException`, with both protection statuses unknown. The
[actual readiness result](verification/c05-recovery-runtime-2026-10-10/host-readiness.json)
correctly refused acceptance with `PROTECTION_QUERY_NOT_VERIFIED` and exit code 2,
without reading either encrypted backup or the key store.

[Ten focused tests](verification/c05-recovery-runtime-2026-10-10/host-guards.tap)
cover active/full protection, suspended/unknown protection, rounded percentages,
wrong volume, query failure, stale/future/malformed/oversized/missing reports,
explicit arguments, UTF-8 BOM handling and bounded error output. Passing the
checker establishes only its workspace-volume prerequisite, not total recovery
or the protection of unrelated paging volumes. It accepts a fresh complete
conversion state **and** active protection, not a displayed 100% alone. This
follows Microsoft's [volume status definitions](https://learn.microsoft.com/en-us/windows/win32/secprov/win32-encryptablevolume)
and [conversion-status caveat](https://learn.microsoft.com/en-us/windows/win32/secprov/getconversionstatus-win32-encryptablevolume).

The [host observation receipt](verification/c05-recovery-runtime-2026-10-10/host-boundary.json)
records the boundary and unchanged scope. Both Linux distributions are stopped;
the old default remains `kali-linux`. No private data/key was opened, transferred,
restored or sent remotely. No Windows setting was changed. In particular, page-file
encryption was not enabled and no reboot was scheduled: Microsoft documents that
such a setting [requires a restart to take effect](https://learn.microsoft.com/en-us/windows-server/administration/windows-commands/fsutil-behavior),
so merely changing its configuration would not be immediate acceptance.

**Next action in the same C05/H08:** obtain the genuine read-only Windows
administrator check (the cancelled request needs a new owner-triggered attempt),
then choose the verified protection path before processing private data. Do not
infer that BitLocker is off, enable whole-disk encryption automatically, or treat
unknown status as a pass. After that prerequisite, resume the already planned
actual database/six-file restore and access/timing checks, without recapturing the
backups. Off-device copy/key custody and existing Sentry/recipient/recovery-goal,
bounded worker/heartbeat/alert/rollback acceptance remain unchanged. C03 stays
deferred; no publication, production access, account/MFA change or commit/push.

### Owner-Triggered Windows Retry

The owner's next request triggered one further read-only `RunAs` attempt using
the existing permanent helper. The owner reported selecting Yes, but Windows
still had a pending consent process and ultimately returned
`Operasjonen ble avbrutt av brukeren`. The elevated helper did not produce a new
receipt: the file still contains the unelevated 01:13:34 UTC `CimException`.
This does not establish why the confirmation failed or contradict the owner's
reported action. The waiting command and its consent process have now exited;
no automatic retry was made.

The [retry receipt](verification/c05-recovery-runtime-2026-10-10/host-retry.json)
records the 01:21:12 UTC fail-closed assessment. No backup/key was opened, no WSL
runtime was started, and no settings or provider data were changed in this step.
Previous runtime and backup acceptance remains delivered. **Next: start the
existing read-only helper directly from an elevated Windows PowerShell window
on the PC, then immediately assess its fresh receipt.** A chat confirmation is
not a substitute for a successful Windows result; neither is this second
cancelled operation evidence that disk encryption is off. Do not create another
recovery plan or reinstall the already accepted runtime.

<a id="c05-heartbeat-status-10-october-2026"></a>
## Worker Status False-Pass Correction, 10 October 2026

The Windows-dependent private restore remains pending. Work continued on the
independent C05 operational-status boundary already identified in the operational
preflight above. This is not a new task, deployment or full application scan.

The actual status CLI was executed with isolated database/keyring fixtures.
With a passed activation and active schedule, its default check previously
returned `ok: true` even when no successful heartbeat existed. A newer failed run
without an error-code string, an old success with a false stale flag, and malformed
or future success timestamps also passed. The [before-fix run](verification/c05-operational-preflight-2026-10-10/heartbeat-status-before.tap)
reproduced four failing groups; the prior TLS and temporary-restore checks still
passed. No live worker was invoked to reproduce these conditions.

`supabase-account-deletion-worker-status.cjs` now reports a separate
`heartbeatState`: missing, pending, failed, stale, unknown or healthy. An active
schedule alone cannot pass. Non-string/invalid/future heartbeat timestamps fail
closed, and a later failed run cannot hide behind a missing error-code string.
The existing SQL contract's 36-hour limit is also calculated from its generated
timestamp; exactly 36 hours remains accepted, while one millisecond over fails.
Recovered older failures and genuinely recent successes remain accepted. The
separate strict post-activation flag keeps its existing meaning.

[After-fix regressions](verification/c05-operational-preflight-2026-10-10/heartbeat-status-after.txt)
pass: 22 connection/status groups, 12 existing worker behavior groups, 25 existing
heartbeat groups and the activation integrity check. A mutation control removes
only the new gate and reproduces false readiness again. Text output explicitly
names a missing heartbeat. These tests execute the actual CLI with isolated
boundaries; they do not prove live worker processing or alarm receipt.

The [actual read-only staging result and source hashes](verification/c05-operational-preflight-2026-10-10/heartbeat-status-readback.json)
confirm `heartbeatState: missing`, no activation/schedule/success, `ok: false`
and the expected exit code 1. An initial system-trust-only attempt rejected the
certificate chain; the existing custom CA then succeeded with certificate
verification still enabled. The target was explicitly bound to staging before
credential access, never the ambient default project. No insecure fallback was
introduced. The transaction was read-only and rolled back. No deployed worker,
schema, queue, schedule, feature flag, account, retention or production setting
was modified, and no Windows prompt or backup was opened in this step.

The existing Sentry tab still displays its sign-in form. No account was created,
login attempted, project configured or test event sent. Recipient, Sentry access,
real symbolicated alert receipt, bounded hosted-worker/heartbeat proof and the
existing protected restore/copy/key/recovery-objective requirements remain open.
Earlier backup, runtime, TLS and deployed-worker evidence remains delivered.
Only the local operator CLI and its focused tests changed; no app/admin UI,
remote backend, publication, commit or push was performed.

<a id="c05-sentry-signin-boundary-10-october-2026"></a>
## Sentry Sign-In Boundary, 10 October 2026

The next C05 step inspected access to the existing monitoring provider, without
reopening completed application or runtime work. The previous temporary Sentry
tab was no longer present. A fresh visit to `https://sentry.io/auth/login/` showed
the ordinary sign-in form with Google, GitHub, Azure, organization SSO and
email/password options, not an authenticated organization or project.

One Google sign-in selection was blocked by the browser's security review:
no specific Google account or explicit approval for that OAuth flow had been
confirmed. A subsequent read-only UI observation was also rejected by the same
boundary. No successful login or consent was observed. No credentials were
entered, alternative provider/browser route attempted, terms accepted, account
created, project configured or test event sent. This is an access prerequisite,
not evidence of a Sentry service outage or a product defect.

The owner has been asked to sign in directly using the existing Sentry account,
or identify and explicitly approve the Google account for this sign-in, and to
name the test-alert email recipient. Do not infer a Sentry identity or recipient
from the KurdLove administrator address. Do not request passwords or codes in
chat. If a later flow requires new permissions, terms or account creation, stop
at that specific boundary rather than treating earlier general approval as
permission for it.

**Current remainder is unchanged:** actual symbolicated alert receipt, bounded
hosted worker/heartbeat acceptance, protected real database/media restoration,
off-device copy/key custody and owner-approved recovery objectives. The Windows
prerequisite was not retried and no private backup/key was opened. Completed
CLI regression, TLS, backup, synthetic runtime and deployment evidence remains
delivered. C03 stays deferred. Only local evidence/plan/snapshot documentation
changes in this step; no production, account/MFA, job, retention, application
code, publication, commit or push changes.

<a id="c05-paired-restore-rehearsal-10-october-2026"></a>
## Paired Backup Restore Rehearsal, 10 October 2026

Sentry access and the Windows private-data prerequisite remain pending. This
independent preparation stays within C05/H08; it does not repeat the delivered
runtime installation or claim that real backups were restored.

`pnpm supabase:recovery-restore:rehearse --synthetic` accepts only that exact mode.
It cannot take a private backup path, key or restore flag and never reads the
real backup directory or Windows keyring. Artificial rows, two file bodies and
non-login PostgreSQL fixture roles are not KurdLove user/admin accounts. The
paired manifests use the existing database, Storage and AES-GCM formats; both
are encrypted and reopened in memory with temporary synthetic keys.

The [final native receipt](verification/c05-recovery-runtime-2026-10-10/paired-restore-b6b0dc39-c411-4703-8876-2fa04371ad63.json)
records actual export from one disposable PostgreSQL cluster and restoration
into a separate fresh cluster. Different bootstrap roles prevent a collision
when restoring the complete password-free role export. The archive is restored
with owners and grants retained, in one transaction and with stop-on-error.
All four COPY tables, seven rows, one sequence state and five relation
ownership/RLS records match. Two restored files total 28 artificial bytes and
match their hashes and archived Storage ownership/path metadata. Fixture row
filtering, denied writes/deletes, foreign keys and check constraints pass.
Deliberately changed row content, file content and disabled RLS are rejected by
independent after-read checks before cleanup.

The already pinned image runs without network, host binds, persistent data
volumes, container logs or elevated container user; data is on tmpfs. Cron
launching stays off and pg_net is not preloaded. No software was installed.
Both containers were removed, a label-filtered container listing was empty,
and only `KurdLove-C05-Recovery` was stopped. The old Linux registration remains
untouched and stopped. The [initial successful rehearsal](verification/c05-recovery-runtime-2026-10-10/paired-restore-fe63d350-f65c-4e61-baa8-14132a905365.json)
is preserved; the final run adds actual disabled-RLS rejection and stricter inputs.

[Recorded checks](verification/c05-recovery-runtime-2026-10-10/paired-restore-checks-verified.json)
pass 31 new groups, 11 existing runtime guards and 33 existing Storage groups:
wrong project/archive/capture, corrupt or missing files, duplicate objects/buckets,
malformed COPY fields, reordered/duplicate rows, sequence changes, ownership/RLS
drift, unsupported data sections, forbidden container configuration and rejection
of real-backup command arguments. The first child-process report attempt was
blocked by the process sandbox; its [incomplete receipt](verification/c05-recovery-runtime-2026-10-10/paired-restore-checks.json)
is not counted as a pass. Direct execution and subsequent permitted report capture
passed. The shared runtime source changed only to export existing constants;
its previous probe behavior is unchanged.

**Limits and current remainder:** this is synthetic format/role/file restoration,
not private recovery, hosted Supabase Auth/Storage API acceptance, off-device
protection, Vault root-key recovery or an agreed recovery-time objective. The
approximately 20 seconds is only this small fixture's duration. The test-only
launcher is not a private recovery command; real source restoration must still
address managed-schema/extension ownership and actual access rules after the
Windows prerequisite is verified. Reuse the existing database and six-file
archives without recapturing them. No backup key access or protection bypass is
implied by this result. Sentry/recipient, bounded hosted worker/heartbeat/alert
proof, separately available copy/keys, recovery objectives and rollback
responsibility remain open. C03 stays deferred and M1 incomplete. No app/admin UI,
live backend, production, account/MFA, job, retention, publication, commit or push
changes were made.

<a id="c05-sentry-identity-10-october-2026"></a>
## Sentry Identity And Recipient, 10 October 2026

The owner explicitly approved the named Google identity and the same email as
test-alert recipient in this conversation. These are no longer unidentified
prerequisites. The address, OAuth callback parameters and authentication details
are deliberately omitted from this repository evidence.

The normal Google account chooser showed a different existing account; it was
not selected. Only the approved email was entered. Google requested a password,
then offered its existing alternative sign-in flow and a Gmail device prompt.
The owner confirmed that prompt on their phone. Google showed Welcome back;
Continue was selected instead of Update password. The OAuth screen requested
only the previously approved email identity. No password, passkey, recovery code
or MFA setting was entered, copied or changed.

Sentry then displayed New Identity: it could not find an existing account with
a verified matching email. Opening New Organization was initially blocked by
the browser safety review because account creation was not yet authorized. No
workaround was used. After the owner specifically approved starting a free
KurdLove account and organization, the ordinary creation form was opened.

The owner subsequently gave explicit action-time approval for Sentry's terms
and privacy policy and completion of the free account with EU data storage,
no card, no paid subscription and no marketing email. The form's immutable
region warning was included in that approval. The standard form was submitted;
the KurdLove organization (slug `kurdlove`) and KurdLove Admin account were
created successfully. Do not repeat these completed consent/identity steps.

Two independent projects are now visible in the reloaded project list:

| Project | Platform | Project ID | Verified settings |
| --- | --- | --- | --- |
| `kurdlove-mobile` | React Native | `4512229567430736` | Spike Protection on; JavaScript source fetching off; SCM source context off; TLS/SSL verification on. Native allowed-domains default retained. |
| `kurdlove-admin` | Next.js | `4512229587681360` | Same four settings, independently reloaded; Allowed Domains restricted to `https://kurdlove-admin-staging.pages.dev`. |

The mobile project's initial `react-native` slug was renamed, not duplicated.
Admin creation selected Error Monitoring and the default high-priority issue
email notification option. The resulting rule and actual delivery have not yet
been exercised. No GitHub, repository, chat or additional identity integration
was connected. No setup wizard, agent plugin or sample-event button was run.

The provider's Subscription overview visibly confirms a free Business trial
with 14 days left, no billing details, no payment method and zero usage/additional
spend across the displayed categories. This is a trial, not a paid subscription
or a claim that Developer-plan limits have already taken effect. No paid plan,
card, usage budget or quota upgrade was selected. The account's continued free
limits must be respected after the trial; do not rely on trial-only features.

No DSN has been installed in app/hosting configuration, no build authentication
token created, no source maps uploaded and no application event sent. Existing
privacy filters remain unchanged. Account/project creation is provider setup,
not symbolicated mobile/admin capture or named-recipient delivery acceptance.

**Current remainder:** connect the existing SDKs in preview/staging only with
minimum required configuration, arrange scoped build-only source-map access,
then verify harmless symbolicated errors, scrubbed payloads and actual receipt
by the already named recipient. Keep replay/screenshots/private content disabled.
Windows protection, actual private restore, bounded hosted workers, independent
backup/key custody, recovery objectives and rollback owner remain open. The
owner is away from the PC; no new UAC or private-backup attempt was started.
C03 stays deferred and M1 incomplete. Provider setup and local plan/evidence/
snapshot documentation changed; no app/backend/production changes, publication,
commit or push.

<a id="c05-sentry-hosted-admin-10-october-2026"></a>
## Hosted Admin Monitoring Acceptance, 10 October 2026

This continues the current C05/H08 remainder, not a new scan or plan. C03 login
stays deferred. The previously accepted local Next/Hermes checks and the owner's
confirmed email receipt remain delivered. This check closes only the hosted
admin capture and its temporary-test cleanup.

### Actual Build And Hosted Capture

The existing admin source was copied into an ignored isolated build directory.
Its client/server/edge instrumentation and privacy module match the originals
byte-for-byte. A temporary synthetic page exists only in that copy. Both the QA
and clean real Next.js optimized builds, type checks and exports passed. Builds
used the approved existing `org:ci` credential in memory, the EU admin DSN,
staging Supabase, zero trace sampling and `staging-c05-hosted`. No private token
or source map is in the public export. No account, MFA or provider setting was
changed. The source maps were uploaded privately for these approved test builds.

[Before check](verification/c05-sentry-hosted-2026-10-10/hosted-before.json)
matches the previously accepted C03 deployment. The Cloudflare UI then confirmed
77/77 QA files uploaded to the existing, separate admin-staging project, version
`7c1129b6-f65b-4154-8f2b-06bb7c8d987f`. Its
[HTTPS receipt](verification/c05-sentry-hosted-2026-10-10/https-qa.json)
checks all 76 public file hashes, 30 HTML aliases, security headers and four
negative paths without cookies or credentials. Cloudflare's Production label
here means the main alias of this staging project, not KurdLove production.

One click on the hosted synthetic button returned SDK HTTP 200 and flush true.
The processed Sentry issue is
[KURDLOVE-ADMIN-3](https://kurdlove.sentry.io/issues/152799368/), event
`7eaedfe510f14bea9c0e2cb2ee969147`, at `2026-10-10T18:11:58.396Z`.
Release is `kurdlove-admin-c05-hosted@2026-10-10`. Sentry resolves the actual
optimized stack to `./app/c05-monitoring-check/page.tsx:32:41` and `27:5`;
the Error-producing function was inlined by the optimizer. No fixture line
from the earlier loopback build is reused as evidence for this event.

The visible processed message redacts the synthetic email/password. The user
is only `c05-synthetic-hosted`; breadcrumb contents and geographic fields are
filtered. Breadcrumb categories/times, locale/timezone and the public staging
request path remain visible. Attachments and replays are zero. This is not a
claim of total anonymity or full raw-JSON inspection. The previously confirmed
email for KURDLOVE-ADMIN-1 remains accepted; no new email receipt is inferred.
Sentry's source-map UI shows QA bundle `85da3dde-01bc-53a6-ac0c-0a6e5a21a22e`
with 31 files and clean bundle `420d32f1-07fd-5643-9ebd-bef4c708e94e` with 29.

### Cleanup Finding And Resolution

The clean build removes the temporary route before compilation. Its 74-file
package contains no test marker, test function or QA path in the 66 inspected
text artifacts. Cloudflare accepted all 74 files as
`02464e72-0c71-4d90-bf53-3fe7aa4175cf`. However, the canonical host still returned
the old QA page with HTTP 200 / cache HIT while the new pinned deployment gave
404 for that path. This failed cleanup check is preserved, not described as a
successful purge or ordinary clean 404 acceptance.

The final package adds only `_redirects` to the otherwise byte-identical clean
files. It retires the old QA path, all its HTML/data descendants and its exact
executable chunk to `/admin/`. This uses the provider's documented
[static redirect precedence](https://developers.cloudflare.com/pages/configuration/redirects/),
without a Worker, zone-wide purge, new permission or backend change. Cloudflare
accepted 75/75 files, active version
`9de6f04d-9691-4fe8-a362-1dd49ada72ca`. The
[final HTTPS receipt](verification/c05-sentry-hosted-2026-10-10/https-retired.json)
passes all 73 public file hashes, 27 HTML aliases, existing headers, four
negative paths plus the private `_redirects` path, and five explicit 302
retirement checks ending at the exact clean admin bytes. Browser navigation
from the old QA URL shows the normal empty login, no test button and no captured
warnings/errors. No login attempt was made.

No old deployment or CDN object was deleted. Old immutable QA code still has
its canonical-origin/environment guard. This is verified route retirement,
not proof that every provider cache object was erased. Preserve these narrowly
scoped retirement rules in any subsequent staging package until the old cached
paths are independently verified expired; never redeploy the QA artifact.
The [final candidate](verification/c05-sentry-hosted-2026-10-10/candidate-retired.json)
contains the exact rules and hashes. The initial
[QA candidate](verification/c05-sentry-hosted-2026-10-10/candidate-qa.json),
[clean candidate](verification/c05-sentry-hosted-2026-10-10/candidate-clean.json)
and [provider result](verification/c05-sentry-hosted-2026-10-10/provider-result.json)
retain the full acceptance boundary without secrets.

### Remaining Boundary

The [final check receipt](verification/c05-sentry-hosted-2026-10-10/checks.json)
records matching candidate/HTTPS evidence, unchanged original instrumentation,
passing monitoring integrity/Metro checks and one-plan/snapshot governance.
No full rescan or native runtime acceptance is inferred from these checks.

Hosted admin Sentry capture is now delivered. Do not repeat it as an unstarted
setup task. No signed native app, mobile event or mobile source-map upload is
claimed. Remaining C05/H08 work is signed native preview configuration/maps/
capture, the existing bounded worker/heartbeat/operational-alert/rollback
acceptance, Windows protection and real private restore, separate copy/key
custody and recovery objectives. M1 remains open. No production, database,
Auth/MFA/role, job schedule, retention, payment, commit or push changed. The
later PLAN/snapshot update is local and is not falsely claimed to be included
in the already-published package.

<a id="c05-sentry-next-native-build-10-october-2026"></a>
## Actual Next And Native Build Check, 10 October 2026

This newer C05/H08 evidence preserves the prior provider setup, filtered SDK
fixture and owner-confirmed email. It checks the actual build pipelines instead
of treating a standalone browser fixture as deployed or installed acceptance.

### Actual Admin Build

An isolated copy of the current admin uses the real Next.js configuration,
installed SDK, client/server/edge instrumentation and privacy implementation.
Five monitoring sources are byte-identical to the working tree. A temporary
synthetic test route exists only in the ignored copy, not in the product source.
Its only data are deliberately fake test values. No app login or user content is
needed. The build uses explicit staging variables, zero traces, no dotenv copy
and the previously approved build-only credential directly from the keyring.
Server-side telemetry is disabled for this static export.

The optimized Next.js build, type validation and static export pass. The
[77-file export receipt](verification/c05-sentry-next-native-2026-10-10/admin-export.json)
records staging-only configuration, 74 checked text files, secret scanning,
30 routes/32 header rules, unchanged instrumentation hashes and the isolated
test source hash. Private source maps are absent from the served export.
The actual Next plugin uploaded two 31-file source-map bundles to the approved
EU admin project, for the initial and diagnostic builds. No source map or
private token was made public.

The [provider receipt](verification/c05-sentry-next-native-2026-10-10/provider-result.json)
records event `80a47a2eed824352b6ee7742e2c0d53c`, received at 17:57:17.347 UTC
in [KURDLOVE-ADMIN-2](https://kurdlove.sentry.io/issues/152797488/), environment
`staging-c05-next`, release `kurdlove-admin-c05-next@2026-10-10`.
The processed stack resolves to `./app/c05-monitoring-check/page.tsx:7:10` and
the capture call at 28:5. The latest source-map bundle is
`c71cc29b-5826-5421-b02b-788767babc77`. The test page also reports SDK processing,
before-send, HTTP 200 and completed flush. These are corroborated by the actual
received event, not a flush-only delivery claim.

The visible event has redacted email/password, stripped breadcrumb content,
only a synthetic user ID, filtered geography, zero attachments and zero replays.
Locale/timezone context remains, so this is not claimed to be context-free.
Fake email/password literals in source context are the approved test code, not
private account credentials. Raw event JSON was not inspected; the claim is
limited to the processed issue UI plus existing privacy behavior tests.
The already confirmed email from KURDLOVE-ADMIN-1 remains delivered; no new
human email receipt is claimed for this newer build event.

Initial clone preparation needed missing shared/types/public-metadata source
dependencies and a corrected configuration-wrapper path. Those were preparation
errors, not product defects. An initial event returned SDK flush success without
confirmed provider receipt. A bounded retry and diagnostic rebuild established
actual receipt; origin propagation is not asserted as a proven cause. The final
issue shows two received events. A temporary fetch observer did not observe the
SDK request and is not used as evidence; SDK diagnostics and the provider UI are.

The localhost origin `http://127.0.0.1:43881` was removed after the test.
Reloaded settings show only `https://kurdlove-admin-staging.pages.dev`, TLS and
spike protection on, JavaScript/SCM source fetching off. The local server is
stopped and temporary test/settings tabs closed. No Cloudflare deployment took
place. This proves the actual admin build locally, not the hosted HTTPS runtime.

### Native Source-Map Association

The baseline iOS export already produced a map Debug ID. Inspection of the
actual Hermes binary showed that this same ID was missing from the bundle.
The initial assumption that the map itself lacked an ID was corrected; the
reproduced defect is the missing bundle-to-map association. The
[baseline receipt](verification/c05-sentry-next-native-2026-10-10/native-before.json)
binds the original Metro file, map and bundle hashes and the missing ID result.

The active mobile Metro configuration now uses the existing Sentry Expo
integration inside `withRorkMetro`, preserving the transformer/image guards.
Web replay and development source-context middleware remain disabled. No new
dependency or secret was added. A focused behavior test verifies the root,
integration order, configuration preservation and those disabled features; it
is included in `pnpm monitoring:check`.

[After-change exports](verification/c05-sentry-next-native-2026-10-10/native-after.json)
successfully produce both iOS and Android Hermes bundles with their respective
map IDs embedded. Exact map and binary hashes are recorded. Both maps and
bundles were checked for the private build token; no finding. Binary scanning
is not claimed as a complete public-environment parser or runtime DSN check.
The first combined-platform command had an unsupported CLI argument; exporting
each platform separately succeeded. That operator error is not an app defect.

These exports run with explicit staging inputs and automatic source-map upload
disabled. They are not signed native binaries, device tests, EAS submissions or
native Sentry event acceptance. The Expo plugin's organization/project warning
belongs to the remaining signed-preview environment setup; no managed build
environment or production configuration was changed here.

### Checks And Remaining Boundary

Actual Next build/types/export, two Hermes exports, the new Metro behavior test,
16 existing privacy groups, monitoring integrity and image-parser safeguards
pass. The image checks retain valid PNG behavior and reject malformed ICNS/JXL.
[Final check receipt](verification/c05-sentry-next-native-2026-10-10/checks.json)
also records passing plan/snapshot and script-registry checks after the updates.

Only mobile Metro configuration, its focused test and check wiring changed in
product/test code. There is no admin UI/backend/Auth/MFA/role/job/retention,
production, payment, publication, commit or push change. C03 login stays deferred.
Remaining C05/H08 work is hosted admin capture, configured signed native previews
with matching private source maps and real capture, the existing bounded
worker/heartbeat/operational-alert/rollback acceptance, Windows protection and
real private restore, separate copy/key custody and recovery objectives. Do not
repeat the completed actual local admin build or the two Hermes association
checks as unstarted work. M1 remains open.

<a id="c05-sentry-build-acceptance-10-october-2026"></a>
## Sentry Build And Alert Acceptance, 10 October 2026

This is the current C05/H08 continuation of the identity/project setup below.
The owner explicitly approved a private `org:ci` build credential and source-map
uploads only for the bounded test builds in the two EU projects. No event-read,
account administration or production access was added to that credential.

The organization token `kurdlove-c05-staging-build-20261010` was created once and
stored with both public project DSNs in Windows Credential Manager. Exact local
write/readback succeeded. No token is included in repository evidence, shell
arguments, client code or plaintext environment files. The local one-time
credential receiver was limited to loopback, a random path, exact origin and a
small body; its first submission failed closed because a no-referrer setting
made the form origin opaque. Same-origin referrer policy fixed that local
transfer without relaxing the origin check. The receiver then closed.

### Test Boundary

A temporary browser fixture imports the unchanged
`apps/web/instrumentation-client.ts` and its existing privacy hooks with the
installed Next.js SDK 10.69.0. It is not a Next.js route, a deployed admin build,
the mobile React Native runtime or an installed native app. It uses only
synthetic values, a single-use button, a strict event-name/fixture privacy check,
zero trace sampling and environment `staging-c05-fixture`. No user content,
application account, Supabase connection, replay or screenshot is involved.

The initial fixture bundler selected a server entry because of a relative
package import, then lacked the browser environment replacement normally done
by Next.js. Both fixture-only setup issues were corrected before sending an
event; product code was not modified. Two source-map artifact bundles were
uploaded during this preparation, the first unused. The actual event uses:

- Release: `kurdlove-admin-c05-fixture@2026-10-10`.
- Project: `kurdlove-admin`, EU project `4512229587681360`.
- Processed artifact bundle: `7a06a0b6-b41f-5ff9-bd74-c282dcbfaa6f`.
- Debug ID: `743cb532-4e19-5ead-b008-01ef92c239d6`.
- [Build receipt](verification/c05-sentry-2026-10-10/build-receipt.json) binds
  the instrumentation, privacy source, minified bundle and external map hashes.
- [CLI receipt](verification/c05-sentry-2026-10-10/upload-receipt.txt) confirms
  validation, upload and completed processing, not merely a queued upload.

The private token was absent from both generated artifacts. Source maps were
not served by the local HTTP server. Admin intake temporarily allowed only the
exact loopback origin `http://127.0.0.1:43879` in addition to the existing staging
origin. After the test that local origin was removed and the staging-only value
was independently reloaded. Source fetching stayed off and TLS verification on.

### Received Event And Email

[First event receipt](verification/c05-sentry-2026-10-10/event-first.json):
`8594d7ea866c4c8cb49de3a876b8889f`, received at 17:30:36 UTC in issue
[`KURDLOVE-ADMIN-1`](https://kurdlove.sentry.io/issues/152795013/).
The server-visible exception is
`C05_ADMIN_SYNTHETIC_20261010 [redacted-email] password=[redacted-token]`.
Sentry resolves the minified stack to `c05-sentry-admin-fixture.ts:26:10`,
function `createControlledAdminError`, matching the source line. The local
pre-send assertion confirms removed synthetic email, password, extra data and
breadcrumb contents. The processed UI shows the redacted exception, empty
synthetic breadcrumb content, zero attachments/replays and only the synthetic
user identifier. The fake literals visible inside uploaded source context are
test code, not leaked production credentials or an unsanitized event message.

The existing high-priority email rule `1354606` recorded one trigger for this
exact issue at 17:30 UTC. It uses suggested assignees with recently active
members as fallback; no new recipients were added. The already named owner
explicitly replied **Ja, e-posten kom** to the exact issue/test-marker question.
Thus actual human email receipt for this bounded event is delivered, not just
inferred from a rule or an SDK flush result. Native crash-rate/worker alerts and
the complete release-specific alert configuration remain separate acceptance.

### Provider Privacy Follow-Up

The first processed event also showed coarse IP-derived geography despite IP
storage prevention. This is provider enrichment, not private app profile data,
and the first event is not described as completely anonymous. Both projects
now save IP storage prevention plus `city`, `subdivision`, `region`,
`country_code` and `ip_address` as additional sensitive fields, following
[Sentry's official instructions](https://www.sentry.help/en/articles/13964201-can-i-disable-ip-geolocation-for-gdpr-compliance).
Saved configuration and successful event-level removal are distinct; the
provider documents 5-15 minute propagation for subsequent events. The first
event is retained as evidence, not silently deleted or rewritten.

One bounded after-test used the exact same bundle and synthetic issue:
[`8001517247cb4287b6fe4857599e3219`](verification/c05-sentry-2026-10-10/event-geo-after.json).
Sentry shows two events, the new event ID, the same correctly symbolicated
26:10 frame, the redacted error, and geography now displayed as
`[Filtered], [Filtered] ([Filtered])`. The test does not claim Sentry never
receives an IP at transport level or that the earlier stored event was erased.
Both projects' saved privacy settings were independently reloaded; only the
admin project has this processed-event proof. The temporary local origin was
again removed and the local server stopped after this one follow-up event.
[Provider result](verification/c05-sentry-2026-10-10/provider-result.json)
records the bounded observations and owner-confirmed email without credentials.
The raw JSON export link was blocked by the browser; no alternate authenticated
API or permission expansion was used. Processed-event checks use Sentry's
visible issue UI, not a claimed full raw-payload inspection.

### Boundaries And Remaining Work

`pnpm monitoring:check` and all 16 existing privacy behavior groups pass.
The local test server is stopped. No app DSN environment, hosted admin package,
mobile build, backend, database, role, MFA, production, payment, job schedule,
retention switch, commit or push changed. The credentials and source-map service
have been exercised only within the approved test boundary. C05/H08 and M1 are
still incomplete: actual hosted admin and signed native build capture, remaining
operational alert/worker/heartbeat acceptance, Windows protection and real
private restore, separate backup/key custody and recovery objectives remain.
Do not repeat account creation, credential setup, this first symbolicated event
or its confirmed email as unstarted work. C03 login stays deferred.

The owner also asked for easy future replacement/management of provider accounts
by the existing superadmin, explicitly at the very end. This is retained under
the current C01 remainder, without creating another plan or treating a client
UI as a place to store provider secrets. No account-management UI was changed.

<a id="c05-native-preflight-10-october-2026"></a>
## Native Monitoring Build Preflight, 10 October 2026

This continues the current C05/H08 remainder. Hosted admin capture, its confirmed
email and cleanup, and the earlier iOS/Android Hermes Debug ID checks stay
delivered. No broad rescan or change to the locked task criteria was performed.

### Provider Readback

[Sanitized readback](verification/c05-native-preflight-2026-10-10/readback.json)
records successful EAS CLI access as the existing owner `lallo`, project
`d0416f74-338a-46dc-a15d-b5488aee30a3`. The preview URL and public-key project
both resolve to the existing staging project. No credential values or signed
artifact/log URLs are included in this evidence.

The preview environment has no Sentry DSN, build token, organization/project,
app environment or release configured. Its existing profile disables automatic
map upload. This is unfinished monitoring setup, not a newly reproduced product
bug. The latest build in the four-row EAS read is an SDK 54 Android preview from
4 August; it cannot certify the current Expo 57.0.21 source. This was not an
exhaustive build-history scan.

`eas account:usage lallo --json --non-interactive` confirms the Free plan,
0/30 total builds, 0/15 Android and 0/15 iOS builds used in the 1 October to
1 November cycle, one concurrent build and zero estimated charges/add-ons.
Quota is time-sensitive and must be checked again immediately before a build.
The Expo browser tab requires login, but the authorized CLI reads work; browser
login is not a prerequisite for these completed reads. No login was attempted.

### Isolated Native Preparation

An ignored local copy contains the existing app configuration, assets, native
plugins and private-backup module. Only this copy sets the public Sentry plugin
organization/project to `kurdlove` / `kurdlove-mobile`. The DSN and staging public
key are passed in memory; the private build token is never passed to Expo
prebuild. No dependency installation or private credential file is created.

The first `--platform all` attempt generated only Android on Windows, after
which the helper's iOS-file assertion failed. Installed Expo CLI code explicitly
filters iOS out on Windows. The bounded retry requests Android explicitly and
passes. No iOS generation, Xcode compile, signed binary or device acceptance is
claimed. The earlier Hermes iOS export remains delivered, not reopened.

[Android prebuild receipt](verification/c05-native-preflight-2026-10-10/android-prebuild.json)
confirms actual native project generation, the Sentry Gradle hook, correct
non-secret `sentry.properties`, no stored auth token, and preserved Android
backup/device-transfer restrictions. Hashes of the active app's `app.json`,
`package.json`, `eas.json` and Firebase configuration are unchanged. The candidate
is a native-configuration check, not a full EAS source archive or release APK.
Its local working directory is `tmp/c05-native-prebuild-android-20261010`;
the bounded operator helper is `tmp/c05-native-prebuild-check.cjs`.

### Remaining Boundary

The approved Sentry `org:ci` token is still protected only on the PC. A scoped
question now asks whether it may be stored temporarily as an Expo project-level
preview secret for one Android test build, then removed after the attempt.
No answer is assumed from generic continuation approval. No Expo environment
write, credential transfer, build request, map upload or mobile event occurred.
Private maps must go only to the approved Sentry project, not be attached to a
public EAS artifact. Existing preview/production profiles remain unchanged.

After that decision, the same remaining acceptance is a bounded signed test
build with exact private source maps, followed by an actual native event and
source-line/privacy verification. iOS real-device signing still requires the
previously unresolved Apple Developer/device access; the Android phone gap also
remains open. Free quota does not remove those requirements. The official
[Expo Sentry build guidance](https://docs.expo.dev/guides/using-sentry/) and
[internal distribution guidance](https://docs.expo.dev/build/internal-distribution/)
were checked for the build-token and iOS signing boundaries.

Windows protection/real private restore, separate backup/key custody, recovery
objectives and the other bounded operational alarms/worker acceptance remain
unchanged. C03 stays deferred. No production, backend, MFA, account, schedule,
retention, app UI, publication, payment, commit or push change was made.

Final focused checks passed: `pnpm monitoring:check`,
`node scripts/native-release-readiness-check.cjs`, and `pnpm plan:check`
(758 plan/evidence links). The local admin plan snapshot was regenerated.
These are configuration/governance checks, not native compilation, signing,
device testing or completed C05 acceptance. No hosted admin snapshot was updated.

<a id="c05-native-archive-10-october-2026"></a>
## Native Upload Archive Guard, 10 October 2026

Continuation stayed inside C05/H08's current native build acceptance. The owner
said Next, not an explicit answer to the pending temporary Expo-secret choice.
No Sentry key was retrieved or transmitted, no remote environment was changed,
and no cloud build was requested. This step checked the actual local upload
payload before any such action, not the entire application again.

### Reproduced Packing Defects

Three bounded defects were observed:

- Both `.easignore` policies omitted the newly created `.local/state` area used
  by C05 backup/recovery work. The existing `repository-file-audit-test.cjs`
  failed after adding cases for backup, recovery and nested private state.
  No backup was decrypted, copied into a test archive or uploaded; the rule was
  corrected before the actual EAS archive inspection.
- EAS CLI 24.12.1's actual archive inspection retained 28 `.git` metadata files.
  Its installed Git client checks `ignore.ignores('.git')` without a trailing
  slash; the old `.git/` rule did not match that specific directory check. The
  installed tar creation subsequently includes the shallow copy. This is a
  reproduced archive-boundary defect, not merely a large-file warning.
- The repository-root `ios/` ignore rule also excluded the existing local
  private-backup module's Swift/podspec files. Four files were absent from the
  actual archive, even though the previous isolated Android prebuild and
  app-level ignore tests passed. That earlier evidence did not exercise the
  repository-root upload policy. No failure of the backup implementation itself
  was inferred, and no previously delivered device-storage code was rewritten.

[First archive receipt](verification/c05-native-preflight-2026-10-10/archive-before.json)
retains the Git and four-file failures after the initial `.local` rule fix.
The privacy-rule regression also failed before the fix; both policies originally
returned false for the local-state exclusions. The official
[Expo ignore-file documentation](https://docs.expo.dev/build-reference/easignore/)
confirms that `.easignore` takes precedence over `.gitignore`; Git exclusion
alone was not evidence of EAS exclusion.

### Fix And Independent Readback

Only the two packing policies and their existing regression test changed:
`.local/` is excluded; `.git` is excluded with the exact EAS directory check;
root native-output exclusions are anchored to generated root/app folders so
module source directories remain included. The active app's earlier ignore-file
edits were preserved. No broad deletion or cleanup was performed.

A fresh `eas build:inspect --platform android --stage archive --profile preview`
completed locally. [Final archive receipt](verification/c05-native-preflight-2026-10-10/archive-after.json)
reports 433 files / 18,745,799 bytes, zero forbidden files and all 18 explicitly
required configuration, monitoring and native-module files present with exact
source hashes. No `.local`, Git, environment-secret, dependency, old signed-build
or generated-state files were found by the recorded archive guard.

[Independent before/after comparison](verification/c05-native-preflight-2026-10-10/archive-comparison.json)
confirms 427 other files unchanged, exactly four existing iOS source files
restored to the payload, 28 Git metadata files removed, and only the two ignore
policies changed. Uncompressed payload size fell from 145,436,017 to 18,745,799
bytes. This is not an APK size measurement. Application/configuration content
and existing keys/backups remain unchanged. No secret-file content was needed
for this comparison.

`node scripts/repository-file-audit-test.cjs` passes with the new private-state,
exact Git-directory and nested native-module cases. All 24 device-backup policy
groups pass, including actual Expo mods and iOS module registration. The source
readiness check and plan governance check are recorded separately; none replaces
native compilation, signing, source-map upload or physical-device acceptance.

### Remaining Boundary

The archive defects are fixed and are not a new task or repeated full scan. The
prior Android prebuild, Hermes IDs, hosted admin event and confirmed admin email
remain delivered. Next remains the scoped choice about temporarily storing the
existing build token in Expo preview for one Android test build, followed by its
removal, a signed build/private maps and actual native capture. Other existing
C05/H08 and H09 remainders are unchanged; C03 remains deferred. No production,
backend, admin deployment, account/MFA, schedule, subscription, EAS Update,
store submission, commit or push change occurred. PLAN and its admin snapshot
are local only.

<a id="c05-native-build-10-october-2026"></a>
## C05 Native Android Build And Secret Cleanup, 10 October 2026

The owner explicitly approved transferring the existing Sentry build token to
the KurdLove Expo project's preview environment for one free Android test build,
then removing that temporary copy. This supersedes the preceding pending-choice
notes. No additional build, paid plan, production activation or store submission
was authorized or performed by this step.

### Actual Build And Scope

[Build and cleanup receipt](verification/c05-native-build-2026-10-10/build-and-cleanup.json)
records EAS build `9e81a519-8e59-46f7-8206-60eb19b0c8d7`, profile
`c05-monitoring`, Android SDK 57, app 1.0.0/version code 3, distribution INTERNAL.
It finished successfully at 19:14:34 UTC using the existing remote keystore with
credential changes frozen. The account remained Free: one of fifteen Android
builds and one of thirty total builds used, no add-ons and zero estimated charge.

The candidate was a separate copy of the already checked archive. Its exact EAS
payload contained 409 files / 17,338,793 uncompressed bytes. 405 application files
were byte-identical. Only the candidate's app/eas configuration, one root-layout
import/effect and a new manual synthetic probe differed; six documentation/web
test-script files were excluded by the existing app-level ignore policy. The
active application's recorded source/configuration hashes stayed unchanged.
No private token was present in source or the inspected upload archive.

The token was created as SECRET, project-only, preview-only after checking there
was no pre-existing variable or other running build. Only the isolated profile
enabled map upload and the mobile DSN; production and ordinary preview profiles
remain unchanged. Staging URL and anonymous-key project reference were verified.
The candidate retains authentication and disables payments and tracing.
This uses the documented [EAS build-environment boundary](https://docs.expo.dev/eas/environment-variables/usage/).

The temporary variable was deleted after the build. The first operator readback
hit a cached pre-delete result and stopped with an assertion instead of claiming
cleanup. A new authenticated process confirmed the variable was absent and all
other environment metadata/value hashes were unchanged; another independent
read at 19:15:43 UTC also found no token. The helper now creates a fresh client
for post-delete checks. The protected original local credential was not revoked
or removed. This proves removal of the Expo environment variable, not erasure of
all provider-internal build history.

### Artifact And Private Source Maps

[APK inspection](verification/c05-native-build-2026-10-10/apk-inspection.json)
records 141,596,446 bytes, SHA-256
`653c99cb805a8c129afb5ac7a926b8869a814b5c28b62d7446eb8b6ff18e3733`.
All 1,775 ZIP entries were read: no exact private-token bytes or `.map` files were
found. The actual Hermes bundle contains the intended staging project,
environment, mobile receiver, release and manual probe. Its debug ID matches
the [authenticated Sentry upload observation](verification/c05-native-build-2026-10-10/source-maps.json):
`78a3c594-7732-4b34-952f-d549ef3ba8fd`, upload
`80b62541-6012-534c-bf63-c48bc6b56b6f`, release
`kurdlove-mobile-c05@2026-10-10`, dist 3. Sentry lists a 24.2 MiB source map and
its matching zero-byte minified reference. No real native event was sent.

The APK contains an Android signing block and EAS reports a successful signed
build. Independent cryptographic signature verification and physical installation
are not claimed. Five synthetic artifact-reader checks passed, including rejection
of private keys, source maps, wrong environments and wrong debug IDs; the isolated
candidate also passed TypeScript.

A filename-only inspection did not find the backup XML names because Android
shortened their packaged paths. Google's checksum-verified standalone
[AAPT2](https://developer.android.com/tools/aapt2) resolved the actual compiled
manifest/resources: `allowBackup=false`, full-backup resource `0x7f160005` at
`res/tK.xml`, and extraction resource `0x7f160006` at `res/3a.xml`. The compiled
[legacy rules](verification/c05-native-build-2026-10-10/compiled-backup-rules.txt)
and [cloud/device-transfer rules](verification/c05-native-build-2026-10-10/compiled-extraction-rules.txt)
preserve all nine excluded domains in each policy, every path `.`, and no include
entry. No backup-policy regression was reproduced or application fix required.
This is compiled-artifact evidence, not a device restore test.

### Remaining Acceptance

Expo Doctor reported 20/21 checks passing and 25 available patch-version updates.
That warning is recorded, not hidden, and does not by itself establish 25 app
defects. No dependency versions were changed during this one-build attempt;
version-warning review stays within the existing native release acceptance.

The test-only deep link `kurdlove://c05-monitoring-check` offers a manual
confirmation before one synthetic capture, without bypassing login or using real
account data. No device opened it here. Native receipt, correct source line,
privacy/alert acceptance and physical testing remain outstanding, as does iOS
signing under H09. The signed Android build and private maps are now delivered
and must not be repeated as missing setup. C03 remains deferred; Windows/private
restore, separate recovery copy/key custody, recovery objectives and the other
existing operational checks remain unchanged. M1 remains incomplete. No backend,
hosted admin, production, account/MFA, schedule, retention, EAS Update, store,
commit or push change occurred. PLAN and its admin snapshot are local only.

<a id="c05-worker-scope-10-october-2026"></a>
## Bounded Worker Candidate, 10 October 2026

The owner requested the next step after the Android build. The existing C05
hosted-worker exercise remains active; no full application scan was restarted.
No Android runtime, emulator or physical phone was available through the inspected
local tool paths, so this does not claim native event acceptance.

The already recorded shared-queue boundary prevents calling either deleting
endpoint with only `limit: 1`. A focused local execution of the unchanged worker
sources additionally reproduced malformed JSON falling back to `{}` and starting
ordinary processing. Supplying `job_id` also did not constrain the existing
claim. These observations use fake Auth/Storage data, not live deletions or an
unauthorized access bypass. Authentication still precedes all processing.

The [candidate and 98 local checks](verification/c05-worker-scope-2026-10-10/local-checks.json)
bind the exact sources and record the delivered change:

- Only candidate copies of the two worker entrypoints are changed, under
  `supabase/candidates/c05-worker-scope`; active/deployed source is not replaced.
- A shared parser requires an object with recognized options. Malformed JSON,
  unknown keys, malformed/null job IDs, noninteger/out-of-range limits and a
  multi-item limit for a scoped request fail before client creation/heartbeat.
- A valid `job_id` uses one of two new service-role-only scoped SQL functions.
  Missing/invalid targets cannot fall back to the shared queue. The complete
  returned batch is checked before irreversible Storage/Auth requests.
- The new account claim retains due-time, legal-hold, retry-limit and stale-job
  checks. The media claim restricts both reference cancellation and claiming to
  the exact queue ID. Existing reference protection and both media feature-flag
  requirements remain in place. Retry/retention semantics are not redesigned.
- Existing valid numeric batch calls keep their original RPC. No old function,
  role, policy, schedule, flag, secret or provider setting is changed by the SQL.

PGlite ran the actual candidate SQL in an isolated synthetic schema. The original
two claim function definitions and grants stayed identical. Tests cover older
foreign jobs, missing/null targets, ordinary/anonymous denials, repeat calls,
held/future/exhausted account jobs, stale-account recovery, media flag gates,
referenced/deleted media, atomic rollback and the exact removal script. The
reference-count fixture is synthetic; this is not full live schema or concurrent
network acceptance. Auth/Storage effects in handler tests are mocked.

The initial test run stopped on a cross-VM object-prototype assertion. Normalizing
the observed RPC argument in that assertion fixed the harness; it did not require
relaxing candidate behavior. The final run passed 98/98. The unchanged active
worker activation guard plus 12 deletion, 25 heartbeat and 22 connection/status
checks passed after the small shared test-fixture extension. Strict TypeScript
checking of the new scope helper passed. This is not a Deno cloud build claim.

### Exact Activation Boundary

The hash-bound candidate consists of `schema.sql`, `rollback.sql`, the two
entrypoints and `_shared/workerScope.ts`; existing CORS/Supabase helpers stay
unchanged by this step. A future package must include the verified shared files and retain
`verify_jwt: true`. Before activation, compare a fresh staging inventory and
downloaded worker sources against the prior verified bundles and check that both
new RPC names are absent. Stop on drift rather than overwrite unrelated changes.

The two active entrypoints and CORS still match the 30 September delivery. The
local Supabase helper differs from that older receipt because of the separately
approved 5 October password-only admin change; it matches that newer
[source receipt](verification/admin-password-auth-2026-10-05/edge-package.json).
This is not a newly discovered authentication defect. Do not silently bundle that
local helper as though it were the 30 September worker's identical dependency:
read the actually deployed helper first and preserve its current authorization
behavior in this scoped package. Any unresolved difference stops deployment for
reconciliation with the existing password-only approval, not a new MFA change.

The exact H03 approval is still pending for adding the two scoped RPCs and
updating only these two staging endpoints. That package does not authorize
unrestricted deletion, a media flag change, a schedule, a new worker secret or
production. Installation/denial afterchecks must preserve existing data and
queue/heartbeat state. Actual destructive acceptance additionally requires an
identified disposable ordinary account/media and its exact request IDs; no extra
administrator is needed. A new empty queue is still not a safe target boundary.

For rollback, first restore both captured pre-change worker bundles and verify
their hashes/JWT configuration; then apply the candidate's `rollback.sql`, which
drops only the two new RPCs without CASCADE. Never remove a newer dependency or
claim that restoring code reverses an already deleted account/file. The local
removal test preserves the original functions, flags and fixture data.

No live Supabase request, SQL installation, deployment, deletion, heartbeat,
schedule, feature-flag/retention change, account/MFA change, production change,
new Expo build, publication, commit or push occurred in this step. The Android
build/maps/secret cleanup remain delivered. C03 is deferred; native/iOS, Windows
protection/private restore, recovery copy/keys/objectives and other C05 operational
acceptance remain open in PLAN.md. The local candidate closes preparation only,
not hosted worker acceptance or M1.

<a id="c05-worker-scope-staging-10-october-2026"></a>
## C05 Scoped Workers: Staging Installation, 10 October 2026

Owner replied `Neste` to the exact two-RPC/two-worker staging approval question.
This supersedes the preceding preparation section's pending activation, not its
remaining successful-job, native or recovery acceptance boundaries.

Evidence: [installation and independent denial receipt](verification/c05-worker-scope-2026-10-10/staging-activation.json)
and [94 active-source checks](verification/c05-worker-scope-2026-10-10/active-checks.json).
The earlier 98-check preparation receipt is preserved unchanged.

### Delivered

- Fresh inventory found 24 staging endpoints, with both workers at version 4.
  Separate source downloads matched the known pre-change entrypoints and shared
  dependencies. Captured bundles are retained for exact code rollback.
- The two hash-bound scoped RPCs were added in one transaction and independently
  read back. Their only application execution grant is `service_role`; public,
  anonymous and authenticated access remain denied. Existing functions/grants
  were unchanged. No data migration or migration-ledger update was performed.
- Only `process-account-deletions` and `process-media-deletions` were deployed,
  now version 5, ACTIVE, with `verify_jwt: true`. All 22 other endpoint records
  were unchanged. Eight separately downloaded source files match the package.
- Actual deployed CORS/auth helpers were preserved byte-for-byte. The separately
  approved local admin-auth helper was not silently included; no MFA setting,
  provider account, password or administrator was changed.
- Eight real HTTP requests with missing/invalid/anonymous authorization or an
  invalid worker secret returned 401. Six direct SQL checks rejected application
  roles or a null target before work. The service-role checks used read-only
  database transactions, not successful worker HTTP calls.
- Independent before/after fingerprints match for all 147 inspected tables,
  including all 108 public tables, Auth, Storage metadata, queues, flags, cron,
  Vault and migration history. There is still one administrator; five existing
  account-request rows, zero media-queue rows and zero heartbeat rows are intact.
- The two active local entrypoints and new scope helper now match the tested
  candidate byte-for-byte. The `--active` check verifies this binding, with
  94/94 local checks passing. Existing 12 deletion, 25 heartbeat and 22
  connection/status regressions plus the activation guard and strict scope-helper
  typecheck passed. These groups overlap and are not one end-to-end test total.

The migration ledger contains 196 rows before and after. The three later
5/7 October language/admin-auth entries explain the increase since the historical
193-row report. This scoped candidate did not change that ledger and does not
claim a new full migration-parity scan.

### Control Exceptions

The first local preflight lacked an explicit staging database context and stopped
before database access. The existing verified staging pooler/CA was then bound
explicitly; certificate verification remained enabled.

The first post-deploy comparison stopped because seven built-in Supabase secret
`updated_at` timestamps changed. Names and digests were identical, and no secret
write command was issued. The comparator now distinguishes those provider-only
timestamps from changed key material and still rejects any name/digest change or
unexplained non-provider metadata change. A fresh separate source download and
database connection passed afterward; no installation/deployment was repeated.
Both observations are retained in the receipt, not reported as new app defects.

### Remaining Boundary

The eight HTTP probes were stopped by authorization. They do **not** prove an
authenticated HTTP 400 response for malformed input. That branch is locally
tested and its deployed bytes verified; the real signed-in acceptance waits for
the existing administrator's deferred C03 login. Do not create another admin or
reuse an invalid password to satisfy it.

No successful scoped job, real deletion, heartbeat, scheduled operation or alarm
delivery was attempted. Successful worker acceptance still requires separately
identified disposable fixtures and exact request IDs, preserving all unrelated
data. Media cleanup flags and automatic schedules remain unchanged. The old
general activation command is not a bounded test and must not be used here.

Rollback remains code-first: restore and verify captured pre-install bundles with
JWT verification enabled, then drop only the two added RPCs using the existing
rollback file. No rollback was executed, and no data restoration is implied.
Production, mobile/admin frontend, provider MFA, retention, subscriptions, Expo,
store publication, Git commit/push are untouched. PLAN.md remains the sole plan;
native/iOS, Windows/private restore and the other documented C05 remainders stay
open. The updated plan/admin snapshot is local, not a new hosted-admin release.

<a id="c05-worker-probe-compatibility-10-october-2026"></a>
## C05 Probe Compatibility, 10 October 2026

The existing staging-admin browser tab showed the normal login form. No password
was guessed/retried, no session was extracted, and no new administrator or login
was created. Owner was asked to sign in privately when available. C03's other
deferred acceptance is not restarted by this observation.

While preparing the bounded worker acceptance, the existing account-lifecycle
probe was checked against the entrypoints promoted in the preceding step. One
relevant regression was reproduced: the isolated loader did not supply the newly
imported `workerScope.ts`, so the probe stopped before external requests. This
affects that operator tool after the v5 source change; it does not invalidate the
earlier A05 delivery or the independently verified C05 staging installation.

Only the existing probe, its tests and the standard worker-check command were
adjusted. The probe now supplies the helper, includes its exact fixture request ID
in the worker body, and claims through `service_claim_account_deletion_scoped` in
the existing service-role transaction. Wrong identity/cardinality still rolls
back before any irreversible request. A missing scoped RPC also rolls back;
there is no fallback to the shared queue. Its heartbeat remains captured locally
and is never represented as a deployed-worker health record.

[Eleven focused checks and source bindings](verification/c05-worker-scope-2026-10-10/probe-compatibility.json)
pass, including the actual current worker source and real Supabase SDK through
future, held, due and replay scenarios. SQL is an in-memory adapter and all fetch
calls are replaced; no original network fetch is reachable. The test exercises
three synthetic file removals before synthetic Auth deletion and queue completion,
preserves the observer, and proves no destructive call on replay. The initial
full-fixture test also needed a UUID-shaped synthetic Auth ID because the real SDK
rejects non-UUID IDs; no product behavior was relaxed to make that test pass.

The standard `supabase:deletion-worker-check` now includes this probe regression
and passed with the existing activation guard, 12 deletion, 25 heartbeat and 22
connection/status checks. Active worker entrypoints and scope-helper hashes still
match the staging-installation receipt. No app/admin source, remote deployment,
SQL, data, account, MFA, flag, schedule, secret, Expo build, commit or push changed
in this step. The sole plan and its local admin snapshot are updated.

This closes local probe compatibility only. Actual authenticated invalid-body
acceptance and a separately identified successful hosted fixture job with
heartbeat/alert evidence remain open. Do not run the general lifecycle command
as an implicit hosted acceptance: this helper executes local worker source, and
its synthetic test is not a real queue, Auth/Storage or deployed-heartbeat proof.
Native/iOS and Windows/private-restore remainders are unchanged.

<a id="c05-apk-signature-10-october-2026"></a>
## C05 Android Artifact Signature Acceptance, 10 October 2026

While actual admin login remains unavailable, the owner's next request advanced
one independent, explicitly outstanding native-build check within C05/H08. The
delivered Android APK was verified cryptographically without rebuilding,
installing it, accessing a private signing key or changing any remote service.
This supersedes only the earlier APK receipt's lack of independent signature
verification; it does not reopen completed build, source-map or cleanup evidence.

[Actual signature and tamper results](verification/c05-native-build-2026-10-10/apk-signature.json)
bind the same EAS build `9e81a519-8e59-46f7-8206-60eb19b0c8d7`, 141,596,446 bytes
and SHA-256 `653c99cb805a8c129afb5ac7a926b8869a814b5c28b62d7446eb8b6ff18e3733`.
Google's [apksigner verification command](https://developer.android.com/tools/apksigner)
from Android Build Tools 36.0.0 returned success using APK Signature Scheme v2,
one RSA-2048 signer and certificate SHA-256
`62a0412fa350e86ea7e6a0efcd9195f095ec11a2705c0d4560b4de66e31119df`.
Other optional signing schemes and SourceStamp were not present; the verifier
accepted the APK using its own manifest platform range without overrides.
No certificate identity comparison with the provider's signing-key registry is
claimed, and no private keystore was downloaded or opened.

The verifier was also run on a separate copy with exactly one payload byte
changed. It rejected that copy with exit code 1 and an explicit chunked-SHA256
integrity mismatch. A second verification of the original succeeded with the
same output and unchanged file hash. The generated corrupted copy was removed
after retaining its diagnostic evidence; the original APK remains intact.

The portable Temurin 17 runtime and Google tools were downloaded from their
official distribution endpoints into a separate workspace directory. Their
sizes and vendor-published checksums were checked before execution; downloaded
archive and verifier hashes are recorded. No system Java installation, PATH,
Android SDK setting, account, password, MFA, backup, database, worker, app source,
Expo environment, build quota, production deployment, commit or push changed.

This closes signature/integrity verification of the existing test artifact only.
It is not installation, execution, native Sentry capture or physical mobile
acceptance. Admin-authenticated worker acceptance, identified hosted jobs and
alerts, actual Android capture, iOS, Windows/private restore and the other
existing C05/H08 remainders remain open. No new plan or broad scan was started.

<a id="c05-recovery-objectives-10-october-2026"></a>
## C05/H08 Owner-Selected Recovery Objectives, 10 October 2026

The owner explicitly answered `Til 24/24` after the proposed test-phase goals.
Record RPO of at most 24 hours and RTO of at most 24 hours as the selected targets,
not measured capability, a production guarantee or completed recovery acceptance.
The objective choice is no longer a pending owner decision for this test phase.
Production acceptance and named operational responsibilities remain separate.

- RPO measures the gap between the simulated incident time and the latest usable,
  consistent database/file recovery point. Download or archive-verification time
  alone does not establish that point. Daily backup is not enabled by this choice.
- RTO measures elapsed time from the declared start of the recovery exercise until
  the scoped restored data, all six files and required ownership/access checks pass.
  Record retrieval/key-access, restore and validation times; a database-import-only
  timer must not be presented as full recovery time.
- Unknown, incomplete or over-24-hour measurements do not pass. The already
  delivered synthetic restore remains preparation, not a substitute for the real
  backup exercise. These targets are not data-retention or deletion instructions.

The existing host-protection receipt was read, not regenerated. It still records
`2026-10-10T01:13:34.0607164Z`, unknown conversion/protection and `CimException`.
No fresh successful Windows check exists in that receipt. Do not interpret that
as proof that disk encryption is disabled or weaken the protection requirement.
No elevation retry, setting change, private backup/key access or actual restore
was attempted. The next restore prerequisite remains the existing read-only
`scripts/c05-recovery-host-protection.ps1` run directly from an administrator
PowerShell window on the PC, followed immediately by its fresh readiness check.

After that prerequisite, use the existing isolated runtime and encrypted backup
pair for the already planned real restoration; do not recapture or reinstall
completed work merely because this target was selected. Off-device availability,
key custody, actual timing/access proof and named recovery responsibility remain
open. No schedule, retention, account, MFA, cloud service, publication, commit or
push changed. Only the existing sole plan, evidence and local snapshot are updated.

<a id="c05-recovery-owner-retry-10-october-2026"></a>
## C05/H08 Owner-Triggered Windows Retry, 10 October 2026

After selecting the 24/24 objectives, the owner explicitly requested `Kjor`.
One new read-only elevation attempt used the existing host-protection helper,
with a hidden window and no system-setting changes. While it was pending the
owner answered `Ja`. Windows nevertheless returned a cancelled process launch;
the wrapper exited with code 2. This records Windows' result, not a conclusion
that the owner deliberately rejected the prompt or a diagnosis of its cause.

[Bounded attempt receipt](verification/c05-recovery-runtime-2026-10-10/host-owner-retry.json)
records the error and unchanged report. The report still has the earlier
`2026-10-10T01:13:34.0607164Z` timestamp, unknown protection/conversion and
`CimException`. It is not a fresh administrator result. The attempted process
has finished; no second elevation attempt or automatic retry was started.

Actual private restore remains blocked on verified host protection, not on
another chat approval. Run the existing helper directly in an administrator
PowerShell window on the PC, then immediately run the existing `--check`
validator. Its freshness limit and workspace-volume-only scope still apply.
No private backup/key was opened, no restore or Linux startup was performed,
and no encryption, paging, account, MFA, runtime, application, backend,
production, schedule, retention, deployment, commit or push changed. Earlier
runtime, synthetic recovery, Android and worker evidence stays delivered.
Only the sole plan, this evidence and local plan snapshot were updated.

<a id="c05-access-boundaries-10-october-2026"></a>
## C05/C03 Actual Access Boundaries, 10 October 2026

The owner asked Codex to use the available PC, browser and project credentials
directly instead of repeatedly requesting login. A targeted read-only diagnosis
was performed using the existing project-bound Windows keyring entries and the
certificate-verified staging database connection. The staging identity marker
was checked inside a read-only transaction before inspecting the one existing
administrator. No production destination or additional credential was searched.

[Sanitized access evidence](verification/c05-worker-scope-2026-10-10/access-boundaries.json)
shows exactly one active, real super administrator with a confirmed email,
no current ban and no deleted account/profile. The one already stored staging
password does not match the account's password. Comparison returned only a
boolean inside the database; no password hash or credential was retrieved into
the report. No new Auth login attempt, password change, reset email, new account,
role change, token generation or worker invocation was performed. The account's
update timestamp alone does not prove which field changed or who changed it.

The temporary diagnostic initially used `profiles.id` and was rejected with
SQLSTATE 42703. It was corrected to the existing `profiles.user_id` relationship
from the project's authentication code, then completed successfully. This was
a diagnostic-script mistake, not a newly reproduced application defect or task.
Both database connections were closed and the successful transaction rolled back.

A separate read-only Windows query established that the executing process is
not elevated. Access to `Win32_EncryptableVolume` on C: fails with `CimException`,
native error 2, `PermissionDenied` / `Access denied`. No new UAC attempt was
started. This clarifies the local permission boundary; it does not establish
that the disk is unencrypted. No backup/key, restore, Linux runtime, encryption,
paging or other system setting was changed.

Existing database/service access is usable for authorized diagnostics but is
not an authenticated administrator session and must not be presented as one.
The outstanding authenticated worker/admin acceptance needs a valid normal
admin credential or existing authorized session. Private restore still needs
the fresh elevated protection result. Prior delivered tests remain delivered;
no new scan, task, deployment, source change, commit or push was made. The
existing remainder was reviewed without reopening completed work. No additional
general permission request is needed for the actions already authorized.

<a id="c05-signing-identity-10-october-2026"></a>
## C05 Android Signing Identity, 10 October 2026

The owner requested autonomous continuation of available work. The existing
C05 signature report explicitly left provider signing identity comparison open.
This independent read-only step closes that named limitation without repeating
the APK signature/tamper test, creating a build or opening private signing keys.

[Public certificate readback](verification/c05-native-build-2026-10-10/signing-identity.json)
binds the existing FINISHED internal Android build `9e81a519` and project
`d0416f74` to `com.kurdlove.app`. Its freshly calculated APK SHA-256 is unchanged.
Exactly one non-legacy build credential exists for that application identifier;
its default registered certificate fingerprint exactly matches the APK signer:
`62a0412fa350e86ea7e6a0efcd9195f095ec11a2705c0d4560b4de66e31119df`.
The provider's certificate creation/update timestamp is 27 July 2026; no new
signing identity was created for this test.

The normal EAS credentials fragment requests private keystore material, so it
was not called. A query-only, field-allowlisted selection requested only public
identifiers and certificate metadata, authenticated with the existing Expo CLI
session. No keystore, password, token value, FCM key or service-account key was
requested or written. The temporary checker initially failed to resolve its
GraphQL package before any network operation; resolving the installed CLI's real
module path fixed the checker. This was not an application defect.

The old signature receipt remains an accurate historical record. This newer
receipt supersedes only its `signerIdentityComparedWithProvider: false`
limitation. It does not prove installation, native event capture, iOS or physical
mobile acceptance. Authenticated admin/worker testing, Windows/private restore,
off-device recovery and the other named remainders stay open. No remote mutation,
new build, application/backend change, private key access, deployment, commit or
push occurred. Only the existing plan, evidence and local snapshot were updated.

<a id="c05-android-runtime-10-october-2026"></a>
## C05 Android Runtime Acceptance, 10 October 2026

The owner's autonomous continuation proceeds with the already named Android
runtime remainder. No delivered build, signing, source-map or cleanup step was
repeated. The existing APK `9e81a519`, with its unchanged verified SHA-256, was
installed on a dedicated Android 16/API 36 x86_64 emulator on this PC. This is
the compiled Android application, not the web app or Expo Go, and not a physical
phone. [Runtime acceptance](verification/c05-native-build-2026-10-10/android-runtime.json)
records installation, actual event, source mapping, filtering and cleanup.

### Local Runtime

Official Google emulator, platform tools, command-line tools and AOSP image
archives were checked against their repository sizes and SHA-1 checksums, with
local SHA-256 receipts. [Toolchain receipt](verification/c05-native-build-2026-10-10/android-toolchain.json)
preserves these inputs. Windows already supported WHPX; its actual accelerator
check passed. No Windows security, virtualization, global PATH, existing device,
real account or signing credential was changed. The emulator was started with
host cameras/audio, emulator metrics and saved snapshots disabled.

Large-download attempts and the legacy AVD creator encountered local setup
problems, not application defects. Downloading checked ranges completed the
same official archives. The archive's emulator files needed local package
registration; the legacy creator then failed resolving its Android settings
folder. An explicit dedicated AVD configuration used the verified system image.
The vendor's SDK inventory command also bootstrapped its official replacement
CLI; subsequent calls used its no-metrics option. No Android project scaffolding,
account authentication, provider integration or subscription was added.

The PC screenshot helper returned unsupported-interface error `0x80004002`.
Android's own screenshot and UI hierarchy reads supplied observation instead.
Windows Computer Use keyboard navigation focused the exact `SEND TEST ERROR`
button, verified through the Android hierarchy before pressing Return. No
Windows security dialog, login prompt or input-coordinate fallback was used.
The app then displayed the [completed send queue](verification/c05-native-build-2026-10-10/android-send-result.png).

### Actual Provider Result

The existing EU mobile project received exactly one observed event in
`KURDLOVE-MOBILE-1`, event `d70a490184ce4a21be44afca5b6ce693`, timestamp
`2026-10-10T21:20:25.607Z`. It identifies Android 16, Hermes, app version 1.0.0,
build/dist 3, release `kurdlove-mobile-c05@2026-10-10` and environment
`staging-c05-native`. The existing private source map resolves the actual stack
to `/lib/monitoring/c05Probe.ts:19:44` and its caller at `15:25`.

The received exception contains `[redacted-email]` and `[redacted-token]`;
provider geography is `[Filtered]`, breadcrumb message/data is absent from the
visible entries, and attachments/replays both show zero. The SDK's anonymous
installation ID and technical device context remain present; this is not a
claim that the event has no identifiers. No real user was signed in. The source
code context correctly shows the fixed synthetic literals from the approved
private source map, distinct from the redacted runtime exception. Raw JSON
navigation was blocked by the browser and was not retried through another
transport; acceptance is based on the authenticated event/alert UI, not a full
raw-payload audit.

The existing high-priority mobile alert changed from zero to one trigger, with
the history pointing to this exact issue at 21:20 UTC. No rule, priority,
recipient or subscription was changed. This proves rule execution, not delivery
to the inbox. A bounded search reached the correct existing Gmail account, but
a mandatory Workspace smart-features consent screen blocked inbox use. Escape
did not dismiss it. No consent/privacy choice was made, no other mail was read,
and the temporary mail tab was closed. **Mobile alert email receipt remains
unverified.** Earlier owner-confirmed admin email receipt remains delivered.

### Cleanup And Remaining Boundary

The dedicated emulator and owned ADB server were stopped. A second process and
listener readback confirms no owned Android process or listener on 5037/5564/5565
remained; the first immediate shutdown check was simply too early. The offline
test runtime is retained for reuse without another app build. The Sentry issue
remains as identifiable synthetic evidence. No new source maps, credentials,
cloud builds, backend changes, production activation, store publication,
commit or push were made.

This closes installation/startup and the actual handled JavaScript exception
through the compiled Android runtime, source mapping, visible filtering and
existing alert-rule execution. It does not prove a fatal native crash, iOS,
physical-device behavior or end-user flows. The current remainder is mobile
email receipt, existing iOS/physical acceptance, authenticated hosted worker
acceptance, Windows/private restore and the other already named C05/H08 items.
No new task or scan is introduced. M1 remains open.

<a id="c05-android-email-receipt-10-october-2026"></a>
## C05 Android Alert Email Receipt, 10 October 2026

The existing monitoring mailbox now confirms delivery of the already captured
Android event. [Inbox receipt](verification/c05-native-build-2026-10-10/android-email-receipt.json)
records one matching unread message, visibly labelled Inbox, from Sentry. Its
subject contains KURDLOVE-MOBILE-1 and the redacted synthetic exception. The
search-result preview contains the exact runtime event ID
`d70a490184ce4a21be44afca5b6ce693` and 21:20:25 UTC event time; Gmail displays
23:20 local receipt time. No message needed to be opened, and no unrelated mail
was read. This proves inbox receipt, not exact transport latency or raw-header
authentication, which were not inspected.

Gmail's mandatory non-binding privacy-choice screen was completed by declining
both optional Workspace smart features and smart features in other Google
products. The selected off states and the saved-settings confirmation were
observed. This changes the reversible personalization preferences, including
the described Gemini/content-based suggestions and automatic Calendar features;
it does not consent to additional use of mailbox content. Account credentials,
MFA, recipients and Sentry alert settings were not changed.

This supersedes only the earlier unverified mobile-email receipt limitation.
The existing compiled Android handled-JavaScript test now has runtime capture,
private source mapping, visible filtering, alert execution and actual inbox
receipt. No new error, build, upload, emulator run or product change was needed.
Fatal native crash, iOS, physical-device acceptance, authenticated worker tests,
Windows/private restore and the other named C05/H08 remainders are not closed.
M1 remains open; no deployment, commit or push was performed.

<a id="c05-quota-notifications-10-october-2026"></a>
## C05 Quota And Spend Notification Configuration, 10 October 2026

The next named operational remainder was checked through the existing Sentry
session. [Quota and notification receipt](verification/c05-native-build-2026-10-10/quota-notifications.json)
records the trial subscription, six accepted errors out of its displayed one
million allowance, zero dropped/over-quota errors and zero additional spend.
All other displayed usage is zero. There are no billing details or payment
method on file. The displayed trial usage period is 10-23 October; these are
trial limits, not a verified permanent free or production allowance.

The organization already has an 80-percent reserved-volume notification
threshold. The existing monitoring recipient's personal quota settings show
80 and 100 percent, Email delivery, all fifteen listed categories On, and no
displayed organization override. No Save action, notification subscription,
recipient change, threshold reduction, payment, upgrade or extra event was made.

This closes the previously unverified configuration readback only. The real
Android error email remains delivered under its own evidence. It is not a
quota email and cannot prove threshold-crossing delivery. No quota was exhausted
to provoke a notification; post-trial limits and operational cost-alarm
acceptance remain unproven within the existing C05/H08 criteria.

The existing admin tab still shows normal sign-in. No attempt was made with
the previously rejected password. Windows/private restore and other named
dependencies are unchanged. The independent C02 Excel-client attempt could not
reach a workbook because of desktop-control failures, as documented in the
existing C02 report; it is not new application breakage. No product change,
deployment, commit or push was performed. M1 remains open.

<a id="c05-android-fatal-10-october-2026"></a>
## C05 Fatal Android VM Crash, Restart And Email, 10 October 2026

The existing fatal-crash remainder was exercised independently of unavailable
admin/Windows access. [Fatal crash receipt](verification/c05-native-build-2026-10-10/android-fatal-runtime.json)
binds the same delivered APK and its installed bytes to SHA-256
`653c99cb805a8c129afb5ac7a926b8869a814b5c28b62d7446eb8b6ff18e3733`.
No new build, app installation, source upload or product change was made.

The retained isolated Android 16 / API 36 x86_64 device was restarted headlessly,
with no camera, audio or emulator metrics. Only `com.kurdlove.app` for user 0
received one `am crash` request. Android's [official implementation](https://android.googlesource.com/platform/frameworks/base/+/d48d873a2f6dfdcb3962b08bfa025ddb398bb57d/services/core/java/com/android/server/am/ActivityManagerShellCommand.java)
uses an actual VM exception; this was not a direct handled Sentry call or a
force-stop claimed as a crash.

Android logged `FATAL EXCEPTION: main` and
`RemoteServiceException$CrashedByAdbException: shell-induced crash` at
21:46:26.103 UTC. PID 1881 exited; the OS exit record reports
`APP CRASH(EXCEPTION)`. A normal launcher request started PID 2179 with
`Status: ok`; it remained running until deliberate test cleanup. The initial
cold startup's wait command timed out before the activity was observed resumed;
the post-crash restart reported 8,602 ms. These emulator timings are not physical
mobile performance or saved-state recovery acceptance.

Sentry received one **KURDLOVE-MOBILE-2** event,
`50044853c6fd444ab1fe20bbc1d8159a`, with level fatal, handled false,
`UncaughtExceptionHandler`, origin Android and event environment Java.
Staging environment, release and dist 3 match the existing test build.
The top framework frame, ActivityThread line 2377, matches the Android log.
This does not test app-specific Java obfuscation mappings or C/C++ signal handling.

The existing alert's trigger count rose from one to two and its history links
this exact issue at 21:47 UTC. An authenticated Gmail search in the existing
monitoring recipient's account found one unread Inbox message with the matching
issue and exception at 23:47 Oslo time. The message was not opened or modified;
no unrelated mail was read. Email matching is issue-level, not a raw-header or
exact-event-ID/latency inspection. No alarm rule or provider setting was changed.

Visible privacy readback shows zero attachments/replays and filtered geography.
No real user signed in. Anonymous installation/device context, native battery and
foreground breadcrumbs, and main-thread metadata remain visible. Do **not**
generalize the earlier JavaScript sanitization proof to arbitrary native payloads:
this crash contained only a fixed harmless message and did not inject sensitive
content. Native-sensitive-payload filtering is not newly accepted.

Only the owned emulator and ADB server were stopped. A first cleanup observation
still saw a terminating process; final readback shows zero owned runtime processes
and no listeners on 5037/5564/5565. The APK hash is unchanged, earlier evidence is
preserved, and the runtime remains offline for later authorized tests.

This closes this fatal Android VM capture/restart/alert/email slice. iOS, physical
device acceptance, other named operational alarms, authenticated workers and
Windows/private restore remain open under the same C05/H08. No new task, plan,
scope, publication, commit or push; M1 remains open.

<a id="c05-native-recovery-capability-10-october-2026"></a>
## C05 Native Recovery Capability Boundary, 10 October 2026

The existing C05 requirement for rollback, OTA and minimum-version readiness was
checked against the actual delivered Android APK, not inferred from successful
crash recovery. [Capability receipt](verification/c05-native-build-2026-10-10/recovery-capability.json)
contains the artifact identity, compiled settings and a hash-bound targeted source
inventory. Earlier crash/alert/email and signing acceptance remain delivered.

Independent Android `apkanalyzer manifest print` output, parsed as XML, confirms
package `com.kurdlove.app`, version `1.0.0`, versionCode `3`, unchanged SHA-256
`653c99cb805a8c129afb5ac7a926b8869a814b5c28b62d7446eb8b6ff18e3733` and
`expo.modules.updates.ENABLED=false`. Update URL, runtime version and update-channel
request headers are absent. The other `CHECK_ON_LAUNCH=ALWAYS` metadata does not
override the disabled updater. Initial XML inspection stopped because the isolated
SDK had no extracted build-tools; the already downloaded vendor archive was
checksum-verified and extracted locally. No new download or global installation.

Both active config and the preserved built-candidate config lack `updates` and
`runtimeVersion`; none of their build profiles has an update channel. An EAS project
ID and a successful EAS Build do not themselves configure update delivery.
Expo documents the [required setup](https://docs.expo.dev/eas-update/getting-started/)
and [disabled-updater behavior](https://docs.expo.dev/versions/latest/sdk/updates/).
The existing APK therefore cannot receive an EAS OTA fix or rollback directive.
Do not run a remote update command and label its publication as mobile acceptance.

The minimum-version portion is also not accepted. A focused reference check of
273 active app/lib/context source files (excluding generated translation data)
found no release-settings or minimum-version/update-required consumer. Manual
review of startup/access gates, release-setting UI and its two migrations confirms
that `app_version` is operator metadata, not a minimum supported client version.
Observed client-version fields are legal/push metadata. This is a bounded code-path
review, not a claim that all dynamically named code has been formally proven absent.
Changing the admin version field would not supply the missing enforcement path.

The applicable path for this existing test APK is a replacement signed native
build. An operational recovery rehearsal must preserve signing/package identity,
verify stored-data compatibility and keep a known source/backend combination;
relaunching the same APK is not rollback. No second recovery artifact was selected,
built, installed or distributed here. iOS, upgrade/data preservation and named
rollback responsibility remain open. A future OTA configuration would need a new
native build and its own bounded channel/runtime/recovery acceptance; it is not
silently enabled by this inspection.

The existing monitoring runbook now distinguishes these paths and forbids using
an admin metadata edit, an app uninstall/data clear or an anti-bricking bypass as
recovery evidence. No app/backend/provider setting or private signing key changed.
The source hashes and APK remained unchanged. This closes capability identification
only, not the C05 recovery requirement. Same locked task IDs; M1 remains open.

<a id="c05-native-minimum-version-policy-11-october-2026"></a>
## C05 Native Minimum-Version Policy Candidate, 11 October 2026

The existing C05/H08 minimum-version remainder now has a tested, unconnected
[app-side evaluator](../rork-2026-main/expo/lib/release/nativeReleasePolicy.ts), not
another metadata field or a live user restriction. The [test receipt](verification/c05-native-build-2026-10-10/minimum-version-policy-2026-10-11.json)
binds the actual source and test hashes to 103 passing groups, including a 441-case
Android version/build matrix. These are checks, not 103 newly discovered defects.
All 279 sources/configuration files from the preceding capability receipt retain
their hashes; the new evaluator has no startup consumer or imports.

The candidate distinguishes current, optional update, required update, explicit
disable and unavailable policy. It binds each response to platform, application
ID, preview/production, EAS project and backend origin. Revisions older than the
caller's accepted revision, future/expired timestamps, lifetimes over 24 hours,
unknown schema fields and malformed versions are rejected without a blocking
decision or destination. The 24-hour lifetime is a local candidate constraint,
not a deployed service setting. Stable numeric three-part marketing versions are
the current KurdLove contract; prerelease labels fail open rather than being guessed.

Android build numbers remain monotonic across marketing versions, consistent with
[Android's versioning rules](https://developer.android.com/studio/publish/versioning).
iOS build strings support numeric one-to-three-part comparison as described in
[Apple's build-string documentation](https://developer.apple.com/help/glossary/build-string/).
The evaluator does not equate a marketing version with the compiled build identity.
It never offers an Android build at or below the installed build, and it will not
recommend a lower marketing version. This is policy evaluation, not proof that a
native artifact is installable, signed correctly or compatible with stored data.

An update address must match an exact HTTPS address independently supplied by the
trusted build context; a policy cannot add its own trusted destination. Credentials,
fragments, noncanonical addresses and unknown paths/queries are refused. Missing
or invalid configuration does not sign out users, touch storage, erase drafts,
install an artifact or turn on OTA. No network or storage dependency exists here.
The result is a UX decision, not a server authorization/security boundary.

Validation: focused strict typecheck and all 103 groups passed, the app's own
TypeScript 6.0.3 full typecheck passed, targeted app ESLint passed, and the existing
native-readiness check passed with the new suite. The first isolated typecheck
caught a narrowing issue and it was fixed before the final run. An initial whole-app
check with the root's older TypeScript 5.9.3 reported TS2345 in an unchanged media
helper; the app-local supported compiler passes. That unrelated helper was not
changed. The suite is registered in both native readiness and the active app check;
the entire broad app check was not rerun or claimed as new acceptance.

This closes the local evaluator slice only. The current remainder is a trusted,
bounded policy transport with authenticated source, real compiled native identity,
scope-bound revision/cache handling, and startup/foreground/offline acceptance
with localized accessible UI and independently verified distribution addresses.
Do not connect it to private admin release_settings or infer a policy from app_version.
Actual source/backend-compatible replacement and recovery with saved-data
preservation, signing continuity and a named recovery owner remain unproved.
The delivered Android APK remains unchanged and OTA-disabled; no second native
build, deployment, policy publication, live backend/provider change or user gate.
Worker/admin, Windows/private restore, iOS/physical and other named plan remainders
are unchanged. Same C05/H08, no new task IDs or scope refresh; M1 remains open.

<a id="c05-native-release-runtime-11-october-2026"></a>
## C05 Native Release Startup Adapter, 11 October 2026

The next bounded C05/H08 slice is delivered in local source: public policy
transport, isolated revision storage, compiled-device binding, startup/foreground
lifecycle and an English/Sorani update notice. [Verification and boundaries](verification/c05-native-release-runtime-2026-10-11/verification.json)
bind the sources and 32 screenshots to this change. The [103 evaluator groups](verification/c05-native-release-runtime-2026-10-11/policy.json)
and [70 runtime groups](verification/c05-native-release-runtime-2026-10-11/runtime.json)
pass. These are isolated checks, not newly discovered defects or deployed behavior.

`NATIVE_RELEASE_CONFIGURATION` remains null. The root mounts only an inert sibling
notice beside navigation; it does not replace the screen tree or add an auth gate.
Development, Expo Go, web, missing native identity and mismatched app/project/backend
bindings cannot start the device client. Native installed identity comes from
[expo-application](https://docs.expo.dev/versions/latest/sdk/application/), not the
JavaScript manifest's version. Version 57.0.2 was already installed and locked;
it is now an explicit dependency with matching manifest/lock entries. No dependency
upgrade, native rebuild, APK change, policy publication or OTA activation occurred.

The bounded transport uses [Expo fetch](https://docs.expo.dev/versions/latest/sdk/expo/#expofetch-api)
with an exact build-configured HTTPS source, credentials omitted, no session header,
redirect refusal, JSON/UTF-8 validation and a 16 KiB decoded-byte limit. Compressed
wire length is not confused with decoded length. The monitor has a five-second
deadline and short retry coalescing, cancels background/stopped work, rejects late
results and removes expired notices. Source trust is normal HTTPS plus an exact
build URL; certificate pinning or a signed-policy scheme is not claimed.

Storage contains public policy metadata under a complete source/platform/app/
environment/project/backend key. It records revision identity, not an offline
requirement. No live response means no blocking decision, even with a cached rule.
Same-revision content changes, older revisions, corrupt cache, storage errors,
expired responses and changed device binding fail open. Serialized writes prevent
an aborted older operation overtaking a newer revision. A higher valid disabled
revision retires the requirement. No session, draft or user-data deletion is used.

The notice uses existing colors, line icons, localized text and reduced-motion
preferences. It has scrollable content, safe-area padding and 48px minimum buttons.
Account recovery, consent, account management and report/safety routes remain
reachable. Optional updates are dismissible; failed link opening also provides a
continue action. This is an availability-oriented UX control, not backend security.

[Visual results](verification/c05-native-release-runtime-2026-10-11/visual.json)
pass all 32 combinations of 320x568, 390x844, 412x915 and 844x390 viewports, English/
Sorani, optional/required state and 1x/1.6x text. Three representative screenshots
were visually inspected. Interaction checks cover retry, optional dismissal,
failed-link escape, account navigation, seven exclusions, disabled visibility and
a retained sibling draft input. No network request or browser error occurred.
This is the actual notice through React Native Web with a fixture monitor, not
native Modal, Dynamic Type, store-handler, full navigation or persisted-draft
acceptance. Real Android/iOS and physical-phone checks remain separate.

Nine new Sorani entries join the existing Continue label. All ten labels have
matching source evidence and translations; all 4,367 previous catalog rows remain
identical, for 4,376 total. Existing admin/export/source/build artifacts are updated
through their normal generators and the single new source supplement. All 14
historical CSV files remain byte-identical. Catalog checks pass 28/28, local English/
Sorani XLSX round trips 16/16, dynamic patterns 237/237 and font contracts 14/14.
Human linguistic review and hosted language activation are not claimed.

The app-local TypeScript 6.0.3 check and targeted ESLint pass with no warnings.
Native readiness and all 378 package scripts validate. Two wider checks are not
green and are not hidden: the generic network allowlist reports Authorization in
the unchanged language/moderation admin clients; [source reconciliation](verification/c05-native-release-runtime-2026-10-11/language-source-boundary.json)
passes 40/41 with one historical admin audit template no longer located in its
recorded backend wrapper. It remains recorded as unlocated, not deleted or approved.
No backend/authentication change or weakening of those checks is made here.
The broad inventory validation was unintentionally started and stopped during its
in-memory scan; no accepted inventory was rewritten, and no full i18n/app scan is
claimed. Initial fixture-only default-import/browser-environment/readback-field
mistakes were corrected before the final focused checks.

This closes only the local startup/foreground/cache/notice implementation. Next
in this same remainder is the actual hosted policy and independently verified
distribution addresses, a compiled test candidate and genuine native replacement/
recovery with preserved data and signing continuity. The old monitoring APK lacks
this adapter, so it cannot retrospectively enforce this policy. Existing source
hashes from the prior evaluator/APK reports are historical, not proof that this
new candidate is the same build. Worker/admin, Windows/real private restore,
iOS/physical and the other named plan dependencies remain. No provider, account,
backend, production, live policy, build, deployment, commit or push change.
Same locked C05/H08 and M1 open; no new task IDs, scope refresh or work plan.

## C05 Native Policy Hosted 11 October 2026

The next existing C05/H08 slice is delivered: an actual HTTPS policy source on
the isolated `c05-native-release` preview of the existing admin-staging Pages
project. The [five-file candidate](verification/c05-native-policy-hosted-2026-10-11/candidate.json),
[13 source-client/HTTPS checks](verification/c05-native-policy-hosted-2026-10-11/https.json)
and [independent final readback](verification/c05-native-policy-hosted-2026-10-11/readback.json)
are the bounded evidence. This is not a new application release or a full scan.

Cloudflare CLI authentication was expired. The existing ordinary browser session
was still signed in; no session token was extracted, no new API token was created
and no permission/MFA setting was changed. The dashboard explicitly selected
**Preview**, uploaded 5/5 files and confirmed deployment
`f4ec983c-92ac-4613-91d9-83ba5e7d7164`. The main admin deployment remains
`9de6f04d-9691-4fe8-a362-1dd49ada72ca`. This uses the existing
[Pages direct-upload preview workflow](https://developers.cloudflare.com/pages/get-started/direct-upload/),
not the Production/main target shown in that dashboard.

The exact test source is
`https://c05-native-release.kurdlove-admin-staging.pages.dev/native-policy.json`.
Its immutable deployment address returns identical 456-byte JSON. The response
has `Cache-Control: no-store, max-age=0`, JSON content type and `nosniff`. A real
404 document prevents missing paths from returning SPA success; the preview has
no admin app, environment file, source map, private key, user data or APK download.
Only public release/scope metadata and inert static HTML/headers were uploaded.

The policy is **disabled**, with null minimum/latest/update URL and a 23-hour
lifetime. Expiry or an unavailable source cannot block the app. No automatic
refresh job was installed. Later policy changes must use a newer revision and
fresh validity times; this receipt must not be mistaken for an indefinitely
valid release configuration.

The actual app transport and client were executed against the live HTTPS source
using Node Fetch. All 13 groups pass: exact destination/no redirects, omitted
credentials, payload agreement, disabled evaluation, expiry, all five scope
mismatches, scoped public revision storage, offline fail-open, true missing-file
rejection, excluded files, unchanged public-page controls and unchanged local
source/APK hashes. Storage is an isolated in-memory fixture here. This proves the
hosted source/JavaScript-client combination, **not Expo's compiled native fetch,
AsyncStorage, native notice, installation, upgrade or recovery**. The final
readback independently compares both HTTPS policy addresses byte-for-byte.

Expo's existing build record was read through the existing CLI login and confirms
Android internal build `9e81a519-8e59-46f7-8206-60eb19b0c8d7`, version 1.0.0 (3),
finished in the expected project. This is the known baseline only, not a new or
recommended upgrade destination. No signed artifact URL or private signing key
was recorded. The app's package/project/staging-backend binding and direct
`expo-application` 57.0.2 dependency match the installed package. The active
release configuration remains null; app/update/runtime configuration and the
old APK are hash-unchanged. No build, OTA, source-map upload or environment-secret
change was submitted.

The admin dashboard also shows the unchanged main deployment. Before/after hashes
of the three actual public admin, beta-welcome and legal HTML control pages match.
This is not a claim about every asset on every site. Preparation-only mistakes in
the helper's lockfile path, canonical legal-page URL and absent optional update
field were corrected before the final checks; no product defect was reproduced.

**Delivered:** isolated disabled policy hosting and live source-client acceptance.
**Still remaining in the same task:** an independently verified newer native
distribution target, the compiled test candidate and real compatible native
replacement/recovery with preserved data/signing identity. The older APK cannot
gain this adapter through a JavaScript publish. Worker/admin, Windows/real private
restore, iOS/physical and the other named dependencies remain unchanged. The
prior two wider check boundaries are not silently converted to passes.
No production/main deployment, backend, account/security setting, commit or push.
The plan/admin snapshot update is local, not included in the hosted admin bundle.
Same locked C05/H08 and M1 open; no new scope, task ID or work plan.

## C05 Native Upgrade 11 October 2026

The next bounded C05/H08 slice is delivered: a signed Android 1.0.0 (4) test
candidate, installation over the existing 1.0.0 (3) without deleting data,
compiled native receipt of the disabled preview policy, and cold-restart storage
acceptance. This is an emulator upgrade test, not a production release or a full
recovery acceptance.

- [Initial source archive and controls](verification/c05-native-upgrade-2026-10-11/source-archive.json):
  440 repository-relative files, with the required application and private-backup
  sources compared before copying into an isolated temporary candidate.
- [Actual upload inventory](verification/c05-native-upgrade-2026-10-11/upload-inventory.json)
  and [single cloud-build receipt](verification/c05-native-upgrade-2026-10-11/build.json):
  416 application files, one Android internal build, existing signing identity,
  unchanged remote environment and unchanged active-source controls.
- [APK signature, manifest and bundle checks](verification/c05-native-upgrade-2026-10-11/apk-inspection.json):
  cryptographic signature verification, exact baseline signer, correct package,
  build 4, version 1.0.0, non-debuggable, backup disabled with both rules bound,
  OTA disabled, expected test scope/probes, no source-map or private-key files.
- [Baseline](verification/c05-native-upgrade-2026-10-11/baseline.json),
  [installation](verification/c05-native-upgrade-2026-10-11/install.json) and
  [post-upgrade receipt](verification/c05-native-upgrade-2026-10-11/upgraded.json)
  establish the retained guest Sorani setting, identical app UID and original
  first-install time. The last-update time advances and native build is 4.
- [Cold launch](verification/c05-native-upgrade-2026-10-11/restart.json) and
  [post-restart receipt](verification/c05-native-upgrade-2026-10-11/restarted.json)
  confirm retained synthetic AsyncStorage and SecureStore markers, the Sorani
  preference and the scope-bound disabled policy observation.
- [Cleanup](verification/c05-native-upgrade-2026-10-11/cleanup.json) and
  [independent final readback](verification/c05-native-upgrade-2026-10-11/readback.json)
  confirm stopped test listeners, preserved emulator data, identical welcome UI
  trees and all 440 archived source/configuration files still byte-identical.

The cloud build is `56ae6785-4289-4cb5-8460-37ad335bd6d6`, completed at
`2026-10-11T00:05:07.599Z`. The APK is 141,621,158 bytes, SHA-256
`50cd2e947a592650ccb07b462ee56d7f460573516d95a38bcc834bf211bde8ca`.
Its certificate SHA-256 remains
`62a0412fa350e86ea7e6a0efcd9195f095ec11a2705c0d4560b4de66e31119df`,
the already provider-matched baseline identity. No private signing key was read.
The older APK remains unchanged.

Only the isolated candidate changes build configuration, mounts a non-visual
diagnostic component and binds the existing native release adapter to the
previously accepted preview policy. The real application configuration remains
null. The candidate uses local version numbering, no auto-increment, existing
remote credentials, the preview backend, payments off and source-map upload off.
No Sentry build secret or DSN was added to the remote environment. Candidate
TypeScript and focused lint passed before submission. Preflight rejected an
empty test-only DSN value before any cloud submission; it was removed, not
bypassed. The approved single build used the available Free quota, with a zero
estimated additional build cost at submission.

The dedicated Android 16 / API 36 emulator retained its existing data throughout.
Sorani was selected through the actual guest UI and survived a baseline cold
launch before installation. `install -r` then replaced the existing package;
there was no uninstall, clear-data, forced downgrade, root or protection change.
The process logs were cleared only on this dedicated emulator before each new
run, so subsequent receipts cannot reuse the previous run's probe messages.

The native adapter accepted revision `1791674921721` through compiled Expo Fetch
and wrote it to the real AsyncStorage policy namespace. It remains **disabled**,
with no minimum/latest/update URL, and expires at `2026-10-11T22:28:41.721Z`.
The policy namespace did not exist in the baseline app. The probe only reads this
public policy and its own synthetic keys; it does not inspect sessions or private
user content. The synthetic plain and protected markers are first created in
build 4, then retained after a force-stop and cold launch. They therefore prove
build-4 cold persistence, **not protected-store migration from build 3**.

The [baseline screen](verification/c05-native-upgrade-2026-10-11/baseline.png),
[upgraded screen](verification/c05-native-upgrade-2026-10-11/upgraded.png) and
[restarted screen](verification/c05-native-upgrade-2026-10-11/restarted.png)
show the same welcome content and Sorani selection, with identical UI-tree
hashes. This is not linguistic approval or an all-screen visual scan. A harness
readback initially joined repository-relative archive paths under the app root;
that comparison was corrected to the actual repository root, after which all
440 files matched. An initial PowerShell launcher treated ADB's normal startup
stderr as an error; the already started emulator was reused, not started again.
Neither harness issue reproduced a product defect.

**Delivered:** newer signed test artifact, real 3-to-4 package replacement with
guest preference preservation, compiled disabled-policy transport/storage and
build-4 cold persistence. These portions are no longer remainder.
**Still remaining in the same task:** native advisory/required notice and actual
update-destination handling, a compatible recovery replacement with preserved
synthetic state and authenticated/session/draft/media boundaries, and the
already named worker/admin, Windows/real private restore, iOS/physical and other
dependencies. No active update destination is approved in this candidate; its
allowlist is empty. This forward upgrade must not be called rollback or full
recovery. Existing wider-check limitations remain unchanged.

No production/main/admin deployment, backend/account/security change, OTA,
store submission, commit or push was made. The one Expo internal test build and
isolated emulator installation are the remote/device changes. The plan and admin
snapshot are updated locally only. Same locked C05/H08 and M1 open.

## C05 Native Notice And Recovery 11 October 2026

The next bounded C05/H08 exercise delivers actual Android advisory/required
notices, the verified update destination, retirement of the test requirement,
and a signed 4-to-5 forward replacement with preserved synthetic state. The
[notice readback](verification/c05-native-notice-2026-10-11/readback.json) is
**PARTIAL_DELIVERY** because the synthetic guest settings exit is not accepted.
The separate [recovery readback](verification/c05-native-recovery-2026-10-11/readback.json)
is **PASS** within its stated guest/synthetic storage boundary. Neither is
authenticated account-flow, physical-device or full launch acceptance.

### Bound Artifacts And Unchanged Sources

Two isolated internal Android builds used existing signing credentials and
available Free quota, with zero estimated additional build cost at submission:

- [Notice build receipt](verification/c05-native-notice-2026-10-11/build.json):
  `1297e072-4a7e-4ab7-a661-65a75e63f2e3`, version 1.0.0 (4), completed
  `2026-10-11T00:57:16.393Z`. This is a diagnostic build-4 replacement, not a
  downgrade or new production release. APK SHA-256:
  `d23ec8d4d8a0698b131925e9f269d4cac849c17ab37370a7076be53d1e8c72d9`.
- [Recovery build receipt](verification/c05-native-recovery-2026-10-11/build.json):
  `153eb9a5-9a6b-4d6b-9d06-56f059429b31`, version 1.0.0 (5), completed
  `2026-10-11T00:41:01.772Z`. APK SHA-256:
  `dc1dd33aa3e1729e0442b9aca655322e87f628ee6184f7b1c3c2e103a3742152`.

The [notice APK inspection](verification/c05-native-notice-2026-10-11/apk-inspection.json)
and [recovery APK inspection](verification/c05-native-recovery-2026-10-11/apk-inspection.json)
cryptographically verify both packages against the existing provider-matched
certificate `62a0412fa350e86ea7e6a0efcd9195f095ec11a2705c0d4560b4de66e31119df`.
Both remain `com.kurdlove.app`, non-debuggable, with backup disabled and both
backup rules bound, OTA disabled, the expected staging backend and no packaged
private-key files or source maps. No Sentry secret, DSN or remote environment
change was added for these builds.

The [notice source comparison](verification/c05-native-notice-2026-10-11/source-check.json)
binds 417 uploaded files: 413 unchanged, three candidate-only changes and one
synthetic route. The actual notice, policy evaluator, client, transport, monitor
and device modules are byte-identical to active sources. Ordinary authentication
guards are unchanged after removing only the diagnostic route exception; auth
is still required and E2E auth is off. The local route contains no account data.
The [recovery upload inventory](verification/c05-native-recovery-2026-10-11/upload-inventory.json)
binds 416 files, 411 unchanged; it restores the exact active null policy
configuration and replaces the old seeding probe with a read-only recovery probe.
The synthetic public route is absent in build 5. Both candidates passed TypeScript
and focused lint. All **439 non-PLAN archived source/configuration files** and
the remote environment remain unchanged. Historical PLAN.md was updated after
the previous archive and is excluded from that byte comparison; plan governance
is checked separately. The earlier 440-file receipt is preserved, not rewritten.

### Native Notice And Destination Results

The dedicated Android 16 / API 36 emulator ran the real compiled notice through
the candidate-only public test route. The initial cold-link capture
`advisory-visible` shows welcome, not a passing notice; the later warm navigation
and [advisory-ready screenshot](verification/c05-native-notice-2026-10-11/advisory-ready.png)
are the accepted observation. No cold deep-link success is inferred from the
first capture. Local harness NodeList/path handling was corrected without a
product-source change or additional cloud rebuild.

- The Sorani advisory was readable without overlap. All three notice actions
  measured at least 48 dp high; [Not now dismissed it](verification/c05-native-notice-2026-10-11/advisory-dismissed.json).
- The actual Update action opened Android's default WebView handler at the
  independently verified [recovery build distribution](https://expo.dev/accounts/lallo/projects/kurdlove/builds/153eb9a5-9a6b-4d6b-9d06-56f059429b31).
  The [destination screenshot](verification/c05-native-notice-2026-10-11/update-destination.png)
  shows the exact address, successful Android internal build and Install action.
  No browser Install action or store/automatic update was exercised; the signed
  APK replacement below used ADB separately.
- The [required notice](verification/c05-native-notice-2026-10-11/required-visible.png)
  removed Not now, and [Android Back retained the notice](verification/c05-native-notice-2026-10-11/required-back-locked.json).
- **Not accepted:** the [settings exit](verification/c05-native-notice-2026-10-11/required-settings-exit.json)
  reached the app error boundary. This synthetic public route has no
  AppDataProvider; SettingsScreen read `currentUser` before the guest redirect.
  The [error screen](verification/c05-native-notice-2026-10-11/required-settings-exit.png)
  is retained as a non-pass, not hidden by the passing notice/storage results.
  It does not establish failure or success of authenticated settings. No private
  data was exposed, and no authentication rule was relaxed to continue testing.
- [Cold welcome recovery](verification/c05-native-notice-2026-10-11/required-cold-welcome.json)
  and the [actual auth route](verification/c05-native-notice-2026-10-11/required-auth.json)
  remained reachable without login submission or consent changes. The newer
  [disabled revision was received natively](verification/c05-native-notice-2026-10-11/disabled.json),
  leaving no notice on the test route.

Only the five public metadata files on the existing Cloudflare Preview branch
`c05-native-release` changed. Advisory revision `1791679436590` was followed by
required revision `1791680457495`, then final **disabled revision 1791680707923**.
The [final HTTPS receipt](verification/c05-native-notice-2026-10-11/policy-disabled-https.json)
binds exact bytes, no-store, no credentials, expiry
`2026-10-12T00:05:07.923Z` and unchanged admin, beta-welcome and legal HTML.
Minimum/latest/update URL are null again. The [deployment readback](verification/c05-native-notice-2026-10-11/policy-disabled-deployment.json)
records Preview `4c27a3dd-af7b-4f4d-99a6-268c173b835c`; main/admin remains
`9de6f04d-9691-4fe8-a362-1dd49ada72ca`. No automatic policy refresh was created.

### Forward Recovery And Current Remainder

The [4-to-5 installation](verification/c05-native-recovery-2026-10-11/install.json),
[post-install receipt](verification/c05-native-recovery-2026-10-11/upgraded.json),
[cold restart](verification/c05-native-recovery-2026-10-11/restart.json) and
[post-restart receipt](verification/c05-native-recovery-2026-10-11/restarted.json)
all pass. Native version/build is 1.0.0 (5), with the same package, signer, UID
10150 and original first-install time. Guest Sorani and the exact synthetic
plain/protected markers first created in build 4 survive both replacement and
cold restart. The build-5 probe only reads; it cannot seed, restore or repair
them. The welcome UI-tree hash remains
`8a9a5f81608646e257952a6e407a016f13038fb9e5235da69dbb11849f07ab3e`.
There was no uninstall, clear-data, forced downgrade, root or platform-protection
change. The recovery receipt's notice limitation describes that receipt alone;
the separate notice results above must be read with their explicit settings gap.

[Cleanup](verification/c05-native-recovery-2026-10-11/cleanup.json) confirms the
emulator and ADB stopped, zero remaining listeners on 5037/5564/5565, and all
emulator data retained. Build 5 remains installed; the notice variant and its
synthetic route are no longer installed. Original APKs and test receipts remain.

**No longer remainder:** the tested native advisory/dismiss/required-back
behavior, exact update-destination opening, disabled-policy retirement and
compatible forward replacement with guest language/synthetic storage retention.
**Still remaining under C05/H08:** authenticated settings/session/draft/media
acceptance, including resolving or correctly bounding the synthetic settings
non-pass, the existing named recovery responsibility and worker/admin,
Windows/private-restore, iOS/physical and C02 dependencies. Existing wider-check
limitations are not turned green. This is not version downgrade, OTA rollback,
database restore, final candidate freeze or physical mobilization acceptance.
No production/main/admin, backend/account/security, store, OTA or commit/push
change was made. Only the isolated test builds, Preview metadata and emulator
were changed. The same locked plan and admin snapshot are updated locally;
M1 remains open. No new scope, task IDs or full scan.

## C05 Account Exit Guard 11 October 2026

The preceding native exercise's `required-settings-exit` non-pass is the
specific evidence for this C05/H08 correction, not a reason to reopen unrelated
completed screens. The real NativeReleaseNotice previously pushed
`/profile/settings` unconditionally. On the public synthetic route, that mounted
SettingsScreen without AppDataProvider before the guest redirect. The previous
native error-boundary capture remains unchanged and is not relabeled as passed.

The notice now reads the existing AppAccessContext, already above the notice in
the application tree. Its account action selects `/auth` until stored access is
loaded and a live session is present in live-data mode. A verified session still
requiring legal consent goes to `/legal-consent`; a verified, consented session
goes to `/profile/settings`. This is navigation preselection, not an alternative
authentication mechanism or authorization grant. The root access gates, auth
provider, AppDataProvider, actual SettingsScreen and null release configuration
are byte-unchanged. No user data is read, erased, reseeded or published.

The [before-source record](verification/c05-native-settings-2026-10-11/before-source.json)
binds six directly relevant files. The actual component is exercised through
React Native Web with isolated access, routing and device-monitor fixtures:

- [Before regression](verification/c05-native-settings-2026-10-11/before/visual.json):
  32 visual combinations pass, but eight of nine account-destination cases fail.
  These are eight cases of the same unconditional destination, not eight new
  product bugs. Only the already authenticated/consented fixture was correct.
- [After regression](verification/c05-native-settings-2026-10-11/after/visual.json):
  all nine destination cases and 32 visual combinations pass. Cases include
  guest, restoring/unverified access, failed restore without session, local data,
  outstanding consent, verified account, and session/consent changes while the
  notice stays mounted. Each click produces exactly one expected navigation;
  the sibling synthetic draft input stays intact.
- Existing advisory dismissal, failed-link escape, retry, excluded routes,
  disabled configuration, EN/Sorani, light/dark fixture themes, four viewport
  sizes and enlarged text continue to pass, with zero uncaught browser errors
  or network requests. These are simulated viewports/text sizes, not native
  Dynamic Type, keyboards or physical-phone acceptance.
- [Focused checks](verification/c05-native-settings-2026-10-11/checks.json):
  103/103 policy and 70/70 runtime groups, the mobile app's own TypeScript check
  and the affected component's lint pass.
- [Independent readback](verification/c05-native-settings-2026-10-11/readback.json):
  all 32 before/after screenshots are byte-identical. Of 439 previously archived
  non-PLAN source files, only NativeReleaseNotice changes; 438 remain identical.
  All three previous upgrade/notice/recovery APK hashes remain identical.

The existing visual-check script now takes an explicit `--output` directory,
refuses an existing result file and uses a fresh temporary directory by default.
It no longer overwrites the historical 11 October runtime evidence on rerun.
The new access fixtures only supply the existing context and observe destination
calls; they do not mock a successful SettingsScreen mount or real login.

**Delivered locally:** the access-aware notice action and focused before/after
regression. **Remaining in the same C05/H08:** compiled native retest of this
changed action, authenticated settings/session/draft/media acceptance, and all
previously named worker/admin, Windows/private-restore, recovery responsibility,
iOS/physical, C02 and wider-check boundaries. Existing APKs do not contain this
correction, and the old native non-pass is not closed by a local React test.
No new cloud build, quota use, emulator startup, live policy change, provider,
backend/account/security change, store/OTA/production deployment or commit/push
was performed. The active policy configuration is still null; no user-facing
minimum version is activated. The same locked plan and admin snapshot are
updated locally only. M1 stays open; no new task, scope or full scan.

## C05 Native Account Exit Retest 11 October 2026

This is the compiled retest of the preceding access-aware account action under
the same C05/H08. It closes only the reproduced synthetic guest-provider error;
the original failing capture and the local before/after evidence remain intact.
It is not authenticated settings/session/draft/media acceptance.

### Build And Isolation

- [Source comparison](verification/c05-native-account-exit-2026-10-11/source-check.json):
  417 uploaded files, 416 byte-identical to the previous notice candidate. Only
  the real `NativeReleaseNotice.tsx` contains the already delivered correction.
  The access provider, synthetic route and candidate route exclusions are unchanged.
  [Candidate type/lint checks](verification/c05-native-account-exit-2026-10-11/source-tests.json) pass.
- [One build attempt](verification/c05-native-account-exit-2026-10-11/build.json):
  `b915485f-0792-4254-9795-720de14d9f93` finished on the existing Free plan with
  zero estimated cost, unchanged remote environment and no Sentry key/map upload.
  This is internal diagnostic Android 1.0.0 (4), not a new store/OTA release.
- [APK inspection](verification/c05-native-account-exit-2026-10-11/apk-inspection.json):
  SHA-256 `607e2aad4a367b59665d350dd40a491b2b7c83bf8b91cf178aaaba0df1717688`,
  valid existing signer, expected package/build/backend/scope/destination, backup
  and OTA disabled, no private credential files or source maps in the APK.
- [Separate emulator](verification/c05-native-account-exit-2026-10-11/device-ready.json)
  and [fresh installation](verification/c05-native-account-exit-2026-10-11/install.json):
  `C05Settings36`, Android 16/API 36, 1080x2400 at 420 dpi. Existing
  `C05Android36` with the accepted build 5 was not started or downgraded.
  An initial harness startup treated normal ADB daemon output as an error;
  the already-started emulator was observed to finish booting. No second
  instance, security change or product repair was used.

### Actual Native Results

The same scoped Preview policy was temporarily required at revision
`1791683458085`, with a 30-minute expiry and the independently verified recovery
build 5 as its only update destination. The
[required deployment](verification/c05-native-account-exit-2026-10-11/policy-required-deployment.json)
is `2d8f9dc0-2c81-4d2f-833b-c161cb7b7eb2` on `c05-native-release`, not main.
[HTTPS byte/header/evaluator verification](verification/c05-native-account-exit-2026-10-11/policy-required-https.json)
passes and the three unrelated public HTML controls remain unchanged.

- English: [required notice](verification/c05-native-account-exit-2026-10-11/required-en.json)
  -> actual Account settings tap -> [auth screen](verification/c05-native-account-exit-2026-10-11/auth-en.json)
  -> actual Open login tap -> [sign-in form](verification/c05-native-account-exit-2026-10-11/login-en.json).
- Sorani: the language was changed through the actual welcome control, then
  [required notice](verification/c05-native-account-exit-2026-10-11/required-ckb.json)
  -> actual account action -> [auth screen](verification/c05-native-account-exit-2026-10-11/auth-ckb.json)
  -> [sign-in form](verification/c05-native-account-exit-2026-10-11/login-ckb.json).
- Both account actions reach `/auth` without mounting the settings error
  boundary. `/auth` initially shows its existing registration entry, not a
  direct sign-in form; Login is then available without accepting policies or
  creating an account. Email/password remain empty and submit stays disabled.
- All three native notice actions measure 48 dp high and about 329 dp wide.
  Captured screens show no TypeError, ReferenceError, AppErrorBoundary or FATAL
  entry in the bounded ReactNativeJS log. English/Sorani sign-in and the Sorani
  notice screenshots were also visually inspected. This is not a full design,
  TalkBack, font or language-coverage acceptance.
- The compiled auth screenshots still expose the existing English hero image
  accessibility captions in Sorani (`Your Kurdish story starts here.` and
  `Welcome back to KurdLove.`). Keep these as concrete C02 accessibility-text
  remainder evidence, not a reopened C05 route failure or new task.
- Cold diagnostic deep links settle on welcome under the existing root gate;
  a subsequent warm launch reaches the bounded fixture. No claim that the
  synthetic route is a supported cold-start user destination is made.

### Retirement And Readback

The [disabled deployment](verification/c05-native-account-exit-2026-10-11/policy-disabled-deployment.json)
`b388f74c-cc5c-4323-b306-4223a6f2c52d` replaces the requirement with higher
revision `1791683713862`, expiring `2026-10-12T00:55:13.862Z`, with null minimum,
latest and update URL. [HTTPS checks](verification/c05-native-account-exit-2026-10-11/policy-disabled-https.json)
pass; main/admin remains `9de6f04d-9691-4fe8-a362-1dd49ada72ca`.

The first [disabled capture](verification/c05-native-account-exit-2026-10-11/disabled.json)
has no notice but its once-at-start probe still reports the previous cached
required revision. It is preserved, not relabeled. After the asynchronous fetch
and another cold start, [native receipt](verification/c05-native-account-exit-2026-10-11/disabled-received.json)
confirms the exact new disabled revision with no notice or captured error.

[Cleanup](verification/c05-native-account-exit-2026-10-11/cleanup.json) stops the
new emulator and ADB with zero test listeners; both AVDs and their data remain.
All 19 prior-AVD file names/sizes/timestamps match; this is metadata preservation,
not a full userdata hash comparison. The new diagnostic build 4 is retained only
in the stopped separate emulator. The old build-5 AVD remains untouched.

[Independent readback](verification/c05-native-account-exit-2026-10-11/readback.json)
passes eight screenshot hashes, both actual account/auth/login flows, exact
disabled receipt, source controls and the original baseline/notice/recovery APK
hashes. First-run synthetic markers in the fresh emulator are not presented as
upgrade retention. Existing build-5 recovery acceptance is preserved separately;
that old artifact still does not include the corrected account action.

**No longer remainder:** compiled Android guest account-exit retest in English
and Sorani, including the specific earlier guest-provider error. **Still
remaining:** genuine authenticated settings/session/draft/media acceptance,
worker/admin access and named operational alarms, Windows/private restore and
recovery ownership/custody, iOS/physical-device acceptance, C02 and the already
documented wider-check boundaries. No new product edits, backend/accounts/MFA,
main/admin/production/store/OTA deployment, commit or push. Only one diagnostic
build, two scoped Preview metadata deployments and the separate emulator were
used. Active app policy remains null and OTA disabled. The existing PLAN.md and
local admin snapshot are updated; M1 remains open and locked scope is unchanged.

## C05 Authenticated Mobile Storage 11 October 2026

This continues the existing authenticated settings/session/draft/media remainder,
not a new scan. The completed guest-account routing and synthetic build-5
replacement evidence above remain delivered. The newly reproduced defect affects
native encrypted-storage readback; it does not invalidate the earlier guest route.

### Account And Native Boundary

- [One ordinary-account preflight](verification/c05-authenticated-mobile-2026-10-11/preflight.json)
  pins staging `jajzwkfwuoxkvisvznet`, because the general local target differs.
  Existing QA01 credentials came from their named Windows credential entries,
  never from an admin session. Password authentication and own profile/settings/
  legal reads return HTTP 200. Only the probe session is revoked, HTTP 204.
- QA01 is an ordinary nonsynthetic member, but its profile is incomplete,
  completion is below 70, and five current policy acceptances are missing.
  No profile, consent, role, MFA or password change was made. This account is not
  ready for the full authenticated settings/draft/media acceptance.
- The existing corrected guest diagnostic APK was reused on `C05Settings36`,
  without another build, installation, downgrade or data reset. One real native
  form submission shows [Not signed in](verification/c05-authenticated-mobile-2026-10-11/native-sign-in-failure.json),
  in Sorani. The entered email matches QA01 and the password field is masked.
  No retry was made, and filled-form screenshots/credential values were not saved.
- [Cold restart](verification/c05-authenticated-mobile-2026-10-11/signed-out-after-restart.json)
  reaches the normal guest welcome screen, with no captured fatal/error-boundary
  log. Its screenshot was inspected. This is NOT a successful native sign-in,
  consent-gate, logout/revocation, settings or persistence acceptance. In
  particular, server revocation of the failed native attempt is not claimed.
- The same Sorani capture exposes additional English welcome image/accessibility
  captions, including `Kurdish couple overlooking a mountain landscape` and
  `Dating in KurdLove`. These remain evidence for existing C02 consumer acceptance,
  not a new task or a reason to reopen the delivered translation catalog.

### Reproduced Format Defect And Local Correction

The installed and diagnostic-build locks both select Expo Crypto 57.0.2. Its JS
`AESSealedData.fromCombined` forwards string input unchanged, while the Android
native registration takes `ByteArray`. The old app passes its base64 envelope
directly. The earlier permissive Node fixture decoded strings itself and therefore
did not model this boundary. This is a concrete coverage gap in
`scripts/supabase-auth-storage-check.cjs`, not proof that every historical security
test must be restarted. Expo's [byte-based reconstruction example](https://docs.expo.dev/versions/latest/sdk/crypto/)
also uses binary data when rebuilding sealed data.

- [Authentication before-test](verification/c05-authenticated-mobile-2026-10-11/storage-before.json):
  three Android groups reproduce lost readback under the strict byte contract.
  The other 29 groups remain passing. The original native failure is retained.
- The same call exists in just two other app consumers: shared draft encryption
  and local event recovery. [Draft before-test](verification/c05-authenticated-mobile-2026-10-11/drafts-before.json)
  reproduces rejected draft persistence. Event save alone succeeds and is NOT
  counted as recovery; [the subsequent reload/read](verification/c05-authenticated-mobile-2026-10-11/event-read-before.json)
  fails. An incomplete suite that exited without a result was not accepted as green.
- All three consumers now decode base64 with the existing installed `base64-js`
  1.5.1 library, explicitly declared in the app manifest and lock, before passing
  bytes to the native boundary. No encrypted format, address, key, AAD, nonce,
  migration, owner/project guard, plaintext fallback or cleanup policy is changed.
- [Focused local checks](verification/c05-authenticated-mobile-2026-10-11/local-verification.json)
  cover 32 encrypted-auth, 196 API storage, 63 auth mutation and 18 session-race
  groups, two source-integrity checks, app TypeScript and changed-storage lint.
  The auth test also executes the installed Expo JS AES adapter, with simulated
  native storage and Node AES-GCM. These are not real Android/iOS after-tests.
- [Affected-consumer regression output](verification/c05-authenticated-mobile-2026-10-11/storage-consumers-after.json)
  covers 20 existing suites and 3,545 reported cases for drafts, media ownership,
  messages, events, local records and account isolation, plus final TypeScript
  and lint of all three changed consumers. These are reported test cases, not
  3,545 distinct user journeys or a new full-app scan. The initial collection
  wrapper incorrectly marked eight alternate summary schemas as incomplete;
  [independent structured readback](verification/c05-authenticated-mobile-2026-10-11/readback.json)
  verifies every zero exit, positive count, equal passed count and empty failure
  list. The original wrapper receipt is preserved, not silently rewritten.
  Truly empty/incomplete output is still rejected. All local checks pass.
- The same readback verifies the corrected source hashes, the original diagnostic
  source as the auth before-version, six unchanged app/route/release controls and
  all four unchanged APKs. The newly declared base64 dependency is the already
  installed/locked version; there is no broad package update. Receipts contain
  no email address or bearer token. The existing native non-pass remains open.

### Remaining Acceptance

The native failure is consistent with this reproduced library-boundary defect,
but only a corrected compiled app can close the native finding. Next in C05/H08:
compile and retest the correction, then genuine settings/session/draft/media and
compatible replacement acceptance with an eligible existing ordinary test account.
QA01's missing consent/profile completion is a separate prerequisite, not something
silently changed to make a test pass. No consent was accepted in this attempt.

[Cleanup](verification/c05-authenticated-mobile-2026-10-11/cleanup.json) confirms
zero test listeners, stopped emulator/ADB and preserved data. The old build-5 AVD
was not started; all 19 file names/sizes/timestamps match. The first cleanup had
already stopped processes but its Windows PowerShell 5.1 pipeline wrapped the
JSON array; explicit unwrapping and a read-only recheck resolved that harness
count mismatch, without restarting the emulator. No full userdata hash is claimed.

Worker/admin access, Windows/private restore, recovery custody/ownership,
iOS/physical acceptance, C02 and existing wider-check boundaries remain open.
No new cloud build, policy deployment, quota, admin/production/OTA/store release,
provider/account/security change, commit or push. Normal authentication attempts
are the only remote writes; no application data is submitted. M1 stays open.

## C05 Native Storage Retest 11 October 2026

This is the compiled after-test of the preceding encrypted-storage correction,
within the same C05/H08 remainder. It is not a new full scan. The native auth
failure is now closed; draft/event storage is explicitly NOT closed. The
[independent readback](verification/c05-native-storage-2026-10-11/readback.json)
records the mixed outcome and preserves every failed native receipt.

### Candidate And Installation

- One internal Android build, `a0d3fc6d-9b40-4775-987f-db56332d9bdf`, finished:
  [build and unchanged provider environment](verification/c05-native-storage-2026-10-11/build.json).
  The preflight showed the free plan, five of fifteen Android builds used and
  zero estimated cents. No paid build, store submission or OTA was requested.
- Android 1.0.0 (6), `com.kurdlove.app`, SHA-256
  `9c9697f341b106bc8cdc8d74c3b0fe45f6b3d3db994c1cbdbd086a630531ccd9`.
  [APK inspection](verification/c05-native-storage-2026-10-11/apk-inspection.json)
  verifies the existing signer, staging target, non-debuggable app, disabled
  backup/OTA and absence of source maps or private credential files. E2E and
  Sentry are off, authentication is required, and release policy config is null.
- All 417 candidate/archive files are independently hash-checked; 409 are
  unchanged from the preceding candidate. The eight changed files are the
  isolated synthetic test screen, version code, three encrypted-storage
  consumers, null release config and two dependency manifests. No broad upgrade.
  [Candidate TypeScript and lint](verification/c05-native-storage-2026-10-11/candidate-checks.json)
  both pass. The later lock correction below is NOT included in APK 6.
- APK 6 replaced APK 4 on the separate C05Settings36 device without uninstalling
  or wiping data. The first-install time is unchanged. The original
  [install receipt](verification/c05-native-storage-2026-10-11/install.json)
  did not record either UID: its combined `preservedUidAndFirstInstall` flag is
  therefore not accepted as UID proof. Readback explicitly records this harness
  limitation rather than silently rewriting the receipt. The other AVD holding
  build 5 was not started.

### Actual Native Authentication

- One normal QA01 form submission now signs in. No token injection or admin
  session was used. Credentials and the filled form were not captured in the
  evidence. The app reports [signed in with a draft-cleanup warning](verification/c05-native-storage-2026-10-11/native-registration-cleanup-warning.json);
  the warning is retained, not treated as complete success for draft storage.
- The actual [consent gate](verification/c05-native-storage-2026-10-11/signed-in-consent.json)
  is reached. After a force-stop, requesting settings restores the session and
  still reaches [the consent gate](verification/c05-native-storage-2026-10-11/cold-session-consent.json).
  Both [consent controls](verification/c05-native-storage-2026-10-11/consent-controls.json)
  remain unchecked and submit remains disabled. No terms or sensitive-data
  consent was accepted and no profile was completed.
- The gate's ordinary logout action returns to [guest welcome](verification/c05-native-storage-2026-10-11/signed-out.json),
  also after [cold restart](verification/c05-native-storage-2026-10-11/signed-out-after-restart.json).
  Captured error counts are zero; this does not erase the separate cleanup alert.
- Read-only, TLS-verified staging receipts show QA01 session/unrevoked-refresh
  counts changing from [1/1 before](verification/c05-native-storage-2026-10-11/server-before.json)
  to [2/2 after login](verification/c05-native-storage-2026-10-11/server-signed-in.json)
  and [0/0 after logout](verification/c05-native-storage-2026-10-11/server-after.json).
  The previous failed attempt's session is therefore also revoked by normal
  app logout. Profile and consent digests, zero consent records, member role,
  incomplete state, zero factors and the single administrator are unchanged.
- [Existing QA readiness](verification/c05-native-storage-2026-10-11/existing-qa-readiness.json)
  confirms QA01/02/03 all remain incomplete and lack current consent. None is
  accepted as eligible for the full settings/content journey. No other account
  login, creation, role change or consent fabrication was performed.

### Draft Failure And Narrow Lock Correction

The isolated test screen exercises the real auth/draft/event encrypted-storage
modules with synthetic values, not real session keys or uploaded media. Its
[write](verification/c05-native-storage-2026-10-11/synthetic-write.json),
[cold read](verification/c05-native-storage-2026-10-11/synthetic-cold-read.json)
and [clear](verification/c05-native-storage-2026-10-11/synthetic-cleared.json)
all report FAIL. The fixture catches errors at the whole-action boundary, so
these receipts do not identify the exact failing sub-operation. Synthetic
cleanup is NOT confirmed. Data has been preserved for follow-up diagnosis.

The installed Expo FileSystem Android source exposes an identity mismatch:
`FileSystemDirectory.info()` retains the constructor URI, whereas `asString()`
adds a final slash. The app previously required byte-identical directory URIs
before removing its own settled lock. The shared Android fixture now models
the omitted slash. The [before-test](verification/c05-native-storage-2026-10-11/lock-before.json)
reproduces a completed first operation leaving its marker behind and a blocked
second operation. This is a local source-based reproduction, not yet a proven
native explanation for every failure above.

Only `localEventStorageLock.native.ts` changes in the active product this turn:
directory identity accepts either the exact URI or the same URI with one final
slash added. Exact marker identity, empty ownership marker, directory contents,
settled-operation requirement and unknown-lock protection remain unchanged.
No path decoding, broader normalization, expiry-based stealing or deletion of
old/unknown locks is introduced. The two existing test files model the native
contract and add twelve positive/negative cases across Android/iOS fixtures.

[Local after-checks](verification/c05-native-storage-2026-10-11/lock-after.json)
pass all nine affected suites, 810 reported cases, plus active-app TypeScript and
changed-file lint. Unknown contents, alternative paths, concurrent runtimes,
late writes and uncertain acknowledgements remain protected. These are local
tests with simulated OS services, not 810 physical-mobile journeys.

### Current Remainder And Cleanup

Next in this same task: compiled lock/draft/event after-test with more precise
synthetic stage diagnostics, including a safe treatment of already retained
locks. The correction does not authorize deleting unknown old locks, and a
successful fresh-storage test alone must not be called existing-data recovery.
Then perform the remaining settings/draft/media/replacement journey with an
eligible ordinary test profile. The completed native login, cold session,
consent guard and logout/revocation must not be repeated as uncompleted work.

[Cleanup](verification/c05-native-storage-2026-10-11/cleanup.json) confirms stopped
emulator/ADB, zero test listeners and preserved device data. All nineteen prior
AVD file names/sizes/timestamps are unchanged; no complete userdata hash is
claimed. Build 6 remains installed. No root, wipe or host security change.
Worker/admin, Windows/private restore, recovery custody/ownership, iOS/physical,
C02 and the existing broader-check boundaries remain as previously recorded.
No production/admin/main, policy, provider-environment, role/MFA/password,
store/OTA, commit or push change. Normal staging authentication/logout are the
only staging application writes. M1 stays open; plan/admin snapshot changes are local.

## C05 Native Lock Acceptance 11 October 2026

This is the compiled after-test requested above, in the same locked C05/H08
criterion. It is not a fresh full scan. The preceding failed receipts remain
unchanged. [Independent readback](verification/c05-native-lock-2026-10-11/readback.json)
confirms native owned-lock release and fresh encrypted storage, while explicitly
rejecting full acceptance of the installation with retained old locks.

### Compiled Candidate

- One free internal [Android build 7](https://expo.dev/accounts/lallo/projects/kurdlove/builds/4074269b-53ad-4c94-b561-e312c8208b2a)
  completed. [Build receipt](verification/c05-native-lock-2026-10-11/build.json)
  records unchanged provider environment and active-source controls. No new
  product-code correction was made this turn: the preceding local lock fix was
  copied into this isolated candidate.
- Of 417 uploaded files, 414 are byte-identical to build 6. Only the Android
  version code, isolated diagnostic screen and already-corrected native lock
  module differ. The diagnostic screen now records auth/draft/event outcomes
  separately. [Candidate TypeScript and lint](verification/c05-native-lock-2026-10-11/candidate-checks.json)
  pass. Candidate and upload copies were independently hash-checked.
- [APK inspection](verification/c05-native-lock-2026-10-11/apk-inspection.json)
  verifies Android 1.0.0 (7), `com.kurdlove.app`, the unchanged signer,
  non-debuggable installation, disabled backup/OTA, staging target, authentication
  required, E2E/Sentry off and null release-policy configuration. No private
  credential files or source maps are in the APK. SHA-256:
  `d53caa0ff4d0a3d7659d8648d5f6648ba0900ee17cea0ff9cb236950995d11ed`.
- [Upgrade installation](verification/c05-native-lock-2026-10-11/install.json)
  proves actual UID 10150 and first-install time unchanged on C05Settings36.
  Unlike the older receipt, both UIDs were obtained and compared as nonempty
  numeric values. No uninstall, wipe, root or security-setting change.

### Native Cause And Existing-State Boundary

The [owned-lock roundtrip](verification/c05-native-lock-2026-10-11/owned-lock-roundtrip.json)
on the upgraded Android device confirms that a newly constructed directory's
`info().uri` lacks exactly the trailing slash returned by its URI getter.
Both operations complete and release their own markers, leaving no test lock.
This is now native evidence of the previously source-reproduced URI mismatch
and its narrow correction. It is not permission to delete older unknown locks.

[Before](verification/c05-native-lock-2026-10-11/locks-before.json) and
[after](verification/c05-native-lock-2026-10-11/locks-after.json) inventories show
the same two retained locks: the old event-owner lock and shared cover lock,
each with its original empty owner marker. Neither was removed or moved.
The [legacy read before](verification/c05-native-lock-2026-10-11/legacy-before.json)
and [legacy read after](verification/c05-native-lock-2026-10-11/legacy-after.json)
are identical, including the digest of the old synthetic auth record and the
unchanged absence of the old synthetic draft/event records. This is scoped
synthetic-byte/lock preservation, not a complete private-userdata hash proof.

On this existing installation, the new synthetic auth write/read/clear passes.
Draft write and event write still fail; the old event recovery access remains
blocked. Draft cleanup is not confirmed. Event clear succeeds where this test
did not manage to write an event, so it is not accepted as successful event
save/recovery. The granular [write](verification/c05-native-lock-2026-10-11/synthetic-write.json),
[cold read](verification/c05-native-lock-2026-10-11/synthetic-cold-read.json) and
[clear](verification/c05-native-lock-2026-10-11/synthetic-clear.json) retain these
failures. No unknown-lock timeout, stealing or destructive reset was introduced.

### Separate Fresh-Installation Acceptance

A new isolated C05Storage36 Android 36 device was created; neither old device
was cleared or reused as a fresh fixture. The identical APK was
[installed once](verification/c05-native-lock-2026-10-11/fresh/install.json).
Initial and final lock inventories are empty. Its own-lock roundtrip also
passes with the same one-slash native URI contract.

- [Encrypted write](verification/c05-native-lock-2026-10-11/fresh/synthetic-write.json):
  auth, draft and event all pass through the real native storage/crypto adapters;
  values match and plaintext is absent from the stored encrypted records.
- [Read after full process restart](verification/c05-native-lock-2026-10-11/fresh/synthetic-cold-read.json):
  all three values pass without recreation. The action log independently shows
  exactly one write and a cold restart between write and read.
- [Clear](verification/c05-native-lock-2026-10-11/fresh/synthetic-clear.json):
  all three adapters pass. [Final lock inventory](verification/c05-native-lock-2026-10-11/fresh/locks-after.json)
  remains empty; guest welcome is reached after another cold restart.

These are synthetic local addresses and values using actual compiled adapters.
They are not a real registration-draft-retirement, authenticated settings/media
journey, recovery of the old installation, iOS or physical-phone acceptance.
No account login, consent submission, profile completion, backend data write,
role/MFA/password change or new account was performed this turn.

### Cleanup And Exact Remainder

[Existing-device cleanup](verification/c05-native-lock-2026-10-11/cleanup.json)
and [fresh-device cleanup](verification/c05-native-lock-2026-10-11/fresh/cleanup.json)
confirm both emulators and ADB stopped with zero test listeners. Both devices
retain their data and APK 7. The original build-5 device was never started;
its file metadata was unchanged, without claiming a full userdata hash.
The upgraded device's metadata likewise remains unchanged during the separate
fresh-device test.

**Delivered:** compiled owned-lock release and fresh encrypted auth/draft/event
write, cold read and clear. Do not repeat these as uncompleted work.
**Next:** safe recovery/migration for the two retained locks, with no data wipe
or deletion of an unproven active writer's lock; then existing-state draft/event
and registration-cleanup acceptance. The eligible ordinary-profile
settings/draft/media/replacement journey follows. The prior QA01/02/03
incomplete/consent boundary is unchanged; no new readiness claim is made.

Worker/admin, Windows/private restore, recovery custody/ownership, iOS/physical,
C02 and existing broader-check boundaries remain. No production/admin/main,
provider-environment, policy, store/OTA, commit or push change. M1 remains open;
documentation and generated admin plan status are local only.

## C05 Android Process Recovery 11 October 2026

This closes the two retained Android lock directories documented in
[build 7 acceptance](#c05-native-lock-acceptance-11-october-2026), not a new
full scan. The [independent readback](verification/c05-storage-process-2026-10-11/readback.json)
passes for compiled recovery, the existing installation's encrypted
auth/draft/event storage, and preservation of build-7 values through a signed
build-8 replacement and a subsequent full process restart.

### Process Ownership And Local Checks

The existing native per-key directory lock now checks an Android process guard
before filesystem access, including after the asynchronous key hash. A small
local Expo module starts once from the Application lifecycle, before the JS
runtime. It holds an exclusive OS file lease for the entire process lifetime.
JS reload, backgrounding and bridge destruction cannot release it; the bridge
only exposes readiness and recovery counters. This follows the existing
[Expo Application lifecycle](https://docs.expo.dev/modules/android-lifecycle-listeners/)
and Android's [FileLock contract](https://developer.android.com/reference/java/nio/channels/FileLock).

Only after obtaining that lease, the startup code moves strictly recognized
old lock directories to a separate private archive. It preserves the original
zero-byte UUID owner marker and directory contents. It does not delete old
locks, use an age-based timeout, wipe storage or steal a live writer's lease.
Unknown names, missing/extra marker files, nonzero contents and symbolic links
are not recovered. Uncertain process ownership fails closed. This deliberately
does not claim recovery of arbitrary filesystem corruption.

Standalone Android requires the compiled module and exact policy version.
Expo Go, which cannot load this local native module, retains the previous
conservative directory protocol and does not perform recovery. iOS and web
retain their existing behavior; Android evidence does not establish iOS recovery.

- [831 targeted local cases](verification/c05-storage-process-2026-10-11/regression-verified.json)
  pass, including 21 new guard checks and the affected coordination, draft,
  event, encryption and cover regressions. Active-app typechecking and targeted
  lint also pass; candidate checks are recorded separately below.
- [19 compiled Java process/filesystem cases](verification/c05-storage-process-2026-10-11/java-core.json)
  pass with a JDK kept inside the workspace. They exercise actual separate JVM
  processes, competing-lease denial, process termination/reacquisition,
  once-only startup, payload preservation and malformed-path rejection.
  These are host tests, not a substitute for the Android results below.
- The JS guard check is included in the existing quality runner. The separate
  native check explicitly requires a JDK and reports NOT RUN without one.
  No new plan or full quality scan was created.
- Two initial regression collectors misread different existing result schemas;
  their receipts remain preserved. All underlying commands exited zero. The
  final collector verifies their actual case results or explicit summaries,
  rather than treating absent JSON properties as product failures.

### Signed Diagnostic Build

The first candidate, `0d2a2de4-f48c-4059-b1ff-bd4c88ed6411`, was deliberately
[canceled before installation](verification/c05-storage-process-2026-10-11/build.json).
Its missing-module fallback was narrowed to Expo Go only. The revised
[build receipt](verification/c05-storage-process-2026-10-11/revised/build.json)
records `30f2ee55-4891-44e8-a3d9-4f6d3f877416`, Android 1.0.0 (8), FINISHED.
There were two submissions this turn, not one; both were gated by the existing
free-plan/zero-estimated-cost check. No paid plan or environment change occurred.

[APK inspection](verification/c05-storage-process-2026-10-11/revised/apk-inspection.json)
cryptographically verifies the original signer, app ID, build 8, non-debuggable
manifest, backup protection, disabled OTA, single Application process and no
shared UID. Both the native bridge and lease implementation are present in
compiled DEX. The bundle targets staging and contains no source maps or private
credential files. SHA-256:
`6577b7302e4d2e6d829fda1e26586c3c4fde67e1366e36c36101911f8f59d961`.

The [upload inventory](verification/c05-storage-process-2026-10-11/revised/upload-inventory.json)
contains 425 files: 414 prior files are byte-identical, three existing candidate
files changed and eight module/adapter files were added. No previous package
file was removed. The diagnostic route and build number exist only in the
isolated candidate. [Candidate typechecking and lint](verification/c05-storage-process-2026-10-11/revised/candidate-checks.json)
pass. Provider values and active source hashes match their pre-build controls.

### Native Existing-State Acceptance

Two separate Android 16/API-36 emulators used the identical verified APK.
Neither app was uninstalled or cleared; actual package UID and original
installation time were retained in both installation receipts.

1. **Values saved by build 7 survive replacement.** C05Storage36 wrote three
   synthetic values through the real auth/draft/event encryption adapters and
   read them after a build-7 cold restart. After the
   [7-to-8 installation](verification/c05-storage-process-2026-10-11/preserved/install.json),
   [read](verification/c05-storage-process-2026-10-11/preserved/after-upgrade-read.json)
   and [another cold read](verification/c05-storage-process-2026-10-11/preserved/after-upgrade-cold-read.json)
   both match, with plaintext absent from encrypted records. The action log
   proves exactly one write, before installation: no reseeding after upgrade.
   [Clear](verification/c05-storage-process-2026-10-11/preserved/after-upgrade-clear.json)
   and the [empty lock inventory](verification/c05-storage-process-2026-10-11/preserved/after-upgrade-locks.json)
   pass. This proves value preservation, not byte-identical ciphertext.
2. **The two previously retained locks recover on the old installation.**
   C05Settings36 first reproduced the same
   [two directories](verification/c05-storage-process-2026-10-11/locks-before.json)
   and [LocalEventRecoveryAccessError](verification/c05-storage-process-2026-10-11/legacy-before.json)
   in build 7. After the [preserving upgrade](verification/c05-storage-process-2026-10-11/install.json),
   [first-start inspection](verification/c05-storage-process-2026-10-11/locks-after-migration.json)
   shows exactly two recovered directories, zero active lock directories and
   the original two zero-byte owner markers intact in the archive.
   [Legacy readback](verification/c05-storage-process-2026-10-11/legacy-after.json)
   has identical controlled raw-state hashes and now succeeds at event access.
   The old event/draft values were absent before and remain absent: no lost
   content is claimed to have been reconstructed.
3. **Normal operations work on that recovered installation.**
   [Two owned-lock operations](verification/c05-storage-process-2026-10-11/owned-lock-roundtrip.json),
   [encrypted write](verification/c05-storage-process-2026-10-11/synthetic-write.json),
   [full-process cold read](verification/c05-storage-process-2026-10-11/synthetic-cold-read.json)
   and [clear](verification/c05-storage-process-2026-10-11/synthetic-clear.json)
   all pass for auth, draft and event. The
   [final inventory](verification/c05-storage-process-2026-10-11/locks-after-tests.json)
   has no active directories and the same two archived markers; the later
   process reports zero additional recovery. Critical screenshots were inspected.

### Cleanup And Current Remainder

[C05Storage36 cleanup](verification/c05-storage-process-2026-10-11/preserved/cleanup.json)
and [C05Settings36 cleanup](verification/c05-storage-process-2026-10-11/cleanup.json)
confirm both emulators and ADB stopped with zero test listeners. Both devices
retain build 8 and their data. The original build-5 AVD was never started and
its file metadata is unchanged; no full userdata-hash comparison is claimed.
Both upgraded apps reached signed-out welcome after the final cold restart.

**Delivered:** recovery of these two retained Android locks, normal encrypted
auth/draft/event operations on that recovered installation, and preservation of
build-7 encrypted values through replacement and cold restart. Do not repeat
these as open work. Previous auth and guest-flow acceptance remains delivered.

**Next:** the existing real registration-draft cleanup check, then authenticated
settings/draft/media and replacement acceptance with an eligible ordinary test
profile. These are not proved by synthetic storage values. QA01/02/03's
incomplete-profile/current-consent boundary is unchanged. This turn performed
no real login, profile completion, consent acceptance, backend data write,
account/role/password/MFA change or new-account creation.

Worker/admin, Windows/private restore, recovery custody/ownership, iOS/physical,
C02 and the previously named broader-check boundaries remain. No production,
admin/main, provider setting, live policy, store/OTA, commit or push changed.
This is an internal diagnostic Android build, not a frozen launch candidate.
M1 remains open; PLAN and generated admin status are updated locally only.

## C05 Native Registration Cleanup 11 October 2026

**Result: PASS for ordinary native registration-draft retirement after existing-account sign-in.**
The [independent readback](verification/c05-registration-cleanup-2026-10-11/readback.json)
verifies 24 evidence files, seven screenshots, the unchanged APK and nine active
source files against the compiled build-8 upload inventory. No product code or
new build was needed. This continues C05/H08; it is not a new scan or task.

### Actual Native Flow

The existing C05Settings36 Android emulator retained signed 1.0.0 (8), its
original installation time and data. The app remained in Sorani. The test used
ordinary Auth and legal-consent screens, not a synthetic storage-adapter route.

1. On the blank login form, enter only `c05-registration@example.invalid` and
   switch to registration. This creates the actual local registration draft.
   [Registration](verification/c05-registration-cleanup-2026-10-11/draft-created.json)
   shows both consent choices unchecked and continuation disabled. No password,
   registration submission or new account is involved.
2. Force-stop and reopen the app, then return to login. The
   [form receipt](verification/c05-registration-cleanup-2026-10-11/draft-restored.json)
   and [screenshot](verification/c05-registration-cleanup-2026-10-11/draft-restored-screen.png)
   confirm that the local draft survived the cold restart and the password field
   is empty. This rules out claiming cleanup for a draft that never persisted.
3. Sign in once through the ordinary UI with existing QA01, using its protected
   credential without recording it. The app reaches the
   [real consent boundary without a cleanup warning](verification/c05-registration-cleanup-2026-10-11/signed-in-no-cleanup-warning.json).
   The capture is more than five seconds after submission, beyond the draft
   retirement deadline. No native error or alert is present.
4. Leave both consent choices unchecked and use the ordinary
   [do-not-accept/sign-out action](verification/c05-registration-cleanup-2026-10-11/consent-boundary.json).
   After another force-stop/reopen, the
   [empty form receipt](verification/c05-registration-cleanup-2026-10-11/draft-absent-after-login.json)
   and [screenshot](verification/c05-registration-cleanup-2026-10-11/draft-absent-after-login-screen.png)
   show that the draft does not return. No manual draft-deletion action was used.

The prior native registration-cleanup warning is not reproduced in this
retained installation. The compiled Auth path retires the draft after verified
sign-in; ordinary logout does not independently delete the registration draft.
Retirement retains a revision tombstone to prevent stale writers restoring the
draft. This is functional retirement, not forensic erasure of all storage bytes,
new-account signup, email confirmation or full-profile acceptance.

### Server Boundary And Cleanup

Read-only TLS-verified staging queries
[before](verification/c05-registration-cleanup-2026-10-11/server-before.json),
[signed in](verification/c05-registration-cleanup-2026-10-11/server-signed-in.json)
and [after](verification/c05-registration-cleanup-2026-10-11/server-after.json)
show sessions and unrevoked refresh tokens **0 -> 1 -> 0**. Profile and consent
digests, member role, zero MFA factors and exactly one administrator are
unchanged. No profile completion, consent acceptance, account creation or direct
database write occurred. Normal authentication creates and revokes its own
session; this is not described as zero server activity.

[Cleanup](verification/c05-registration-cleanup-2026-10-11/cleanup.json) confirms
the emulator and ADB stopped, zero test listeners, and retained app data/build 8.
The original build-5 AVD was not started and its 19-file metadata inventory is
unchanged; no full userdata-hash comparison is claimed.

### Current Remainder

**Delivered:** this real native registration-draft cleanup flow. Do not repeat
it as open work merely because broader authenticated tests remain.

**Next dependency:** authenticated settings/draft/media and data-preserving
replacement acceptance require an eligible ordinary test profile. A fresh
[read-only readiness check](verification/c05-registration-cleanup-2026-10-11/existing-qa-readiness.json)
finds QA01/02/03 still incomplete, completion score zero and without current
consents. No password was read or login attempted in that readiness check.
Profile facts or consent must not be fabricated, nor access gates bypassed to
claim acceptance. This is the existing prerequisite, not a newly found defect.

Prior completed work and worker/admin, Windows/private restore, recovery
custody/ownership, iOS/physical, C02 and named broader-check boundaries remain.
No production, admin/main, provider/security setting, live policy, schema,
store/OTA, commit or push changed. Only test evidence and local plan/admin
status are updated. M1 remains open.

## C05 Test Profile Prerequisite 11 October 2026

**Result: prerequisite confirmed, not new native acceptance.** The previous
registration-cleanup delivery remains complete. This check does not reopen it.

The existing QA provisioning source names ten project-owned member accounts.
The previous readiness receipt covered only QA01/02/03, so a scoped,
TLS-verified, read-only staging transaction checked the ten known aliases, not
unrelated user records. [Readiness](verification/c05-test-profile-prerequisite-2026-10-11/readiness.json)
and [independent readback](verification/c05-test-profile-prerequisite-2026-10-11/readback.json)
confirm:

- All ten are internal test accounts, with profile and settings visibility
  `none`, no current consent, no completed profile, no birthday and no photos.
  None is eligible for the pending authenticated settings/media journey.
- QA04 is deleted, QA05 suspended and QA08 hidden; these existing negative
  fixtures are not repaired or reactivated. QA09's active status alone does not
  make it complete. QA01 remains an available incomplete member candidate.
- All ten have zero sessions/unrevoked refresh tokens. There is still exactly
  one administrator. QA01's profile/consent digests and all prior three-account
  readiness fields are unchanged. No account password, private image or raw
  birthday/profile biography was retrieved; only readiness flags/counts/digests.
- The nine compiled source files verified in the prior delivery remain
  byte-identical. No emulator, sign-in, new build or product edit was needed.

The ordinary onboarding source permits an incomplete nonsynthetic member but
rejects deleted/hidden/suspended profiles. The existing internal-account
integrity contract excludes QA accounts from real consenting launch-user
counts. An internal test profile must retain its privacy/test classification;
passing this test cannot supply L01/H10 human or physical-device evidence.

**Next specific choice, requested from the owner:** use existing hidden QA01
with clearly fictional adult test data and test media, and exercise ordinary
consent/onboarding only for this internal staging test; alternatively use
owner-supplied profile data/media. No values or acceptance are invented or
inserted into the database while that choice is pending. If proceeding, retain
`is_internal_test_account=true` and both visibility values `none`, use normal
app actions, and verify server state and sign-out afterwards. Do not modify the
negative fixtures or create another administrator.

The existing admin browser tabs 12 and 15 were inspected through their visible
accessibility trees. Both show the normal administrator login form; no usable
authenticated session was observed. No password retry, session extraction or
copying occurred. The separate existing worker/admin prerequisite remains,
not a new authentication defect.

Only local evidence/PLAN/admin snapshot are updated. No account/profile/consent,
schema/security, production, deployment, store/OTA, commit or push changed.
Worker/admin, Windows/private restore, recovery custody, iOS/physical, C02 and
the other named remainders are preserved. M1 remains open.

<a id="c05-native-legal-locale-11-october-2026"></a>
## 11 October: Sorani consent repaired and accepted in signed Android build 9

Same locked C05/H08, continuing the existing authenticated mobile prerequisite.
The owner's `Neste` approved the requested fictional adult, hidden internal
QA01 fixture and ordinary staging consent/onboarding flow. No new task or
launch-user acceptance is created. The existing administrator is not used as
a test account, and the negative QA04/05/08 fixtures remain unchanged.

### Reproduced Failure And Narrow Fix

The existing QA01 signed in once through the real Android login form. In
Sorani, checking both ordinary consent controls and submitting in build 8
failed with the app's consent-save error. The server remained unaccepted.
The [read-only server contract](verification/c05-qa01-onboarding-2026-10-11/legal-server-contract.json)
shows five required published policies, all English and version `2026-08-02`;
the existing RPC rejects other document locales. The client incorrectly sent
the surrounding UI language, `ckb`. No SQL consent write or bypass was used.

The two product changes declare `CURRENT_LEGAL_POLICY_LOCALE = "en"` beside
the published policy version and send it from the existing account-bound
consent API. The Sorani UI remains Sorani and retains its existing notice that
the public documents are English. Checkboxes, versions, account binding,
validation, role/security rules and the backend are unchanged. This does not
claim that the legal documents themselves have been translated or reviewed.

- [Before/after locale checks](verification/c05-qa01-onboarding-2026-10-11/locale-tests-before.json)
  reproduce ten failing groups before the fix; [after](verification/c05-qa01-onboarding-2026-10-11/locale-tests-after.json)
  passes 17/17 across English/Sorani/future-language UI and Android/iOS/web
  source paths, signup/reconsent sources and error propagation.
- [Related auth/consent regression evidence](verification/c05-qa01-onboarding-2026-10-11/regressions.json)
  passes 80 groups (17 new plus 63 existing), with the real policy module in
  the existing auth fixture. The new check is in the existing settings/account
  check command. These source tests are not physical iOS/Android acceptance.
- Active app and isolated candidate TypeScript pass. Changed-source lint has
  zero errors and one pre-existing `ReadonlyArray` style warning. The
  [candidate checks](verification/c05-qa01-onboarding-2026-10-11/build9/candidate-checks.json)
  preserve that warning rather than claiming warning-free lint.

### Signed Native Retest

One free internal EAS Android build was submitted: `61374cb4-63be-4792-a7bd-25c19791e43f`,
version `1.0.0 (9)`. The [425-file archive](verification/c05-qa01-onboarding-2026-10-11/build9/source-archive.json)
preserves 422 build-8 files byte-for-byte; only the two product files and the
Android version code differ. This retains the earlier diagnostic fixture and
is not a frozen store candidate. Expo environment hashes are unchanged; no
private Sentry key, new source-map upload, production setting or OTA is used.

[APK inspection](verification/c05-qa01-onboarding-2026-10-11/build9/apk-inspection.json)
verifies SHA-256 `ecd55f7c9eeb745627d258ae2469a54fade1f1cf3c8e5fe17b7fe0660abe1b69`,
the same cryptographically verified signing certificate, staging binding,
disabled backup/OTA and the existing native process guard. [In-place install](verification/c05-qa01-onboarding-2026-10-11/build9/install.json)
preserves UID `10150`, first-install time and app data. The QA01 session and
Sorani survive the upgrade and cold start without another login.

The actual build-9 UI was checked and submitted again. It reaches
[ordinary onboarding](verification/c05-qa01-onboarding-2026-10-11/consent-retest-passed.png),
and [read-only server retest](verification/c05-qa01-onboarding-2026-10-11/server-retested.json)
now confirms current consents. The profile itself remains unchanged. The
consent defect is therefore delivered, not merely locally tested.

### Exact Onboarding Boundary

Fictional `1995-01-01`, female, Travel/Coffee/Reading and `Stockholm, Sweden`
were entered only through the ordinary UI. A neutral internal-test graphic
was prepared locally but never selected or uploaded. No profile save occurred.

The manual city request did not resolve, so Continue remained disabled.
[Scoped location diagnostics](verification/c05-qa01-onboarding-2026-10-11/location-boundary.json)
show that the same public Stockholm query returns HTTP 403 with the standard
HTTP-library user agent and HTTP 200 with an identified KurdLove client.
This is a host-side comparison, not a captured native network request; it
does not alone prove every native failure cause. The existing app sends no
identifying user-agent header on this call. Its current direct-service
integration needs a compliant solution, not just a test-only database value.
[The provider policy](https://operations.osmfoundation.org/policies/nominatim/)
requires an identified client, attribution, app-wide rate limits and a way
to switch the service without an app release; it also advises caching.
No service substitution, policy workaround or location-backend change was made.

For the normal automatic-location alternative, only this emulator received
mock Stockholm coordinates. Android permission was granted, but the app
still displayed the allow-location fallback after one ordinary retry. The
emulator's providers report no last location. The source also stops waiting
for the human permission dialog after four seconds. Native provider support,
permission-response timing and that misleading fallback require focused
follow-up within this same flow; no physical-device diagnosis is claimed.
No actual user's coordinates were read or transmitted.

A cold restart restores the three selected interests with no JavaScript
errors, as shown by [the UI receipt](verification/c05-qa01-onboarding-2026-10-11/onboarding-after-cold-start.json).
Birth date/gender and the unresolved free-text city do not return: the current
draft contract explicitly excludes identity fields and only saves resolved
location, so this is not asserted to be a new encryption failure or full
draft acceptance. The filenames `onboarding-draft-restored` and
`onboarding-city-draft-restored` identify observations after restart, not proof
that those excluded values were restored. Likewise, `server-consented` is the
failed build-8 readback, and `server-completed` is an incomplete-profile
checkpoint; their actual flags remain authoritative and are not overwritten.

### Cleanup And Remaining Work

Normal UI logout and another cold start reach the welcome screen.
[Final server readback](verification/c05-qa01-onboarding-2026-10-11/server-after.json)
confirms all ten QA sessions and live refresh tokens are zero, the other nine
accounts are unchanged, all ten profiles/photos are unchanged, and there is
still one administrator. Only QA01's approved current consents changed and
remain accepted after logout. Both visibility values remain `none`, and the
internal-test flag remains true. Consent is not a real launch-tester record.

[Independent readback](verification/c05-qa01-onboarding-2026-10-11/independent-readback.json)
verifies the APK, all 425 archived files, 22 current source controls, ten
screenshot hashes, the 80 regression groups and the server-state comparisons.
[Cleanup](verification/c05-qa01-onboarding-2026-10-11/cleanup.json) stops the
emulator/ADB with data retained and no remaining test listeners. All 19
previous build-5 AVD file metadata entries are unchanged; that device was
not started, wiped or upgraded. No private credentials appear in evidence.

**Next is the reproduced city-lookup/permission boundary, then ordinary hidden
QA01 profile completion and the already planned authenticated settings,
draft/media and compatible replacement acceptance.** No requirement was
bypassed to turn this test green. The rest of C05/H08 and all prior delivered
evidence remain intact. No schema/security/MFA, production, hosted admin,
store/OTA, commit or push change. Local PLAN and its existing admin snapshot
are updated; M1 remains open.

<a id="c05-city-lookup-candidate-11-october-2026"></a>
## 11 October: City Lookup and Permission Candidate, Not Activated

This continues C05/H08's reproduced onboarding failure. It is not a new scan,
plan, launch approval or completion of the authenticated mobile acceptance.
The preceding signed build 9 and its native legal-consent evidence remain intact.

### Implemented Locally

- The system permission dialog no longer loses to a four-second timer. GPS has
  a separate 12-second bound and a two-second fallback restricted to a recent
  (five minutes), reasonably accurate (five kilometres) last known position.
  Denied permission and an unavailable position have different messages.
- Account/request departure, same-render double taps, stale manual/automatic
  results, incomplete city/country values and out-of-range coordinates are guarded.
  Account departure during session loading cannot send the old lookup as a new user.
- Native reverse lookup is bounded. Direct public Nominatim/BigDataCloud calls
  have been removed from onboarding. A narrowly scoped city gateway candidate
  replaces the unauthenticated direct transport; its mobile configuration is
  **null** and the server's `ENABLED` flag is **false** until hosted acceptance.
- The gateway is bound to staging `jajzwkfwuoxkvisvznet`, verifies a current
  confirmed-user session, accepts only city/country or coarse coordinates, uses
  POST and exact allowed web origins, and does not forward credentials to the
  provider. It has no database access, service-role key or profile-write operation.
- One named Cloudflare Durable Object queues all upstream calls. Starts are
  separated by at least 1.1 seconds, including after restart. Cache entries are
  capped at 128 with one-day expiry; empty searches expire after five minutes.
  Queue capacity/deadlines, daily limits (20/account, 500/app) and 15-minute
  provider-denial cooldown prevent retry storms. Daily hashed counters and expired
  entries are removed; tokens, email addresses and exact GPS coordinates are not
  persisted. These are pseudonymous rate counters, not anonymous user statistics.
- The provider can be switched server-side without an app update. An identified
  application User-Agent and OpenStreetMap attribution are included. New messages
  and attribution have Sorani translations; place names preserve Sorani/Unicode.

The existing public provider is subject to [Nominatim's usage policy](https://operations.osmfoundation.org/policies/nominatim/):
at most one request/second application-wide, identifying headers, attribution,
caching, no autocomplete/bulk harvesting, and the ability to change providers.
The candidate is for this app's moderate, explicit city lookups, not a general
geocoding API. See [Cloudflare's SQLite-backed Durable Object guidance](https://developers.cloudflare.com/durable-objects/best-practices/access-durable-objects-storage/).
No new paid subscription or provider terms were accepted.

### Evidence and Limits

- [Actual source tests](verification/c05-location-lookup-2026-10-11/onboarding-location-check.json):
  **59/59** including iOS/Android/web adapters, slow human permission, GPS timeout,
  account changes, invalid results, authenticated gateway, provider cooldown,
  cache expiry, shared serialization and quotas. These are isolated tests, not
  a claim of real iPhone/Android device execution.
- [Onboarding draft regressions](verification/c05-location-lookup-2026-10-11/onboarding-draft-safety-check.json):
  **45/45**; [legal locale](verification/c05-location-lookup-2026-10-11/legal-consent-locale-check.json)
  **17/17** and [auth mutations](verification/c05-location-lookup-2026-10-11/auth-mutation-safety-check.json)
  **63/63**. **184 total.**
- [Independent readback](verification/c05-location-lookup-2026-10-11/independent-readback.json)
  validates result schemas/counts and ten source hashes. The first summary had a
  null total because the auth suite uses `checks/status`, not `total/passed`;
  it is retained as evidence and corrected by this explicit independent readback.
- [App-owned TypeScript, changed-file lint and four Sorani labels](verification/c05-location-lookup-2026-10-11/quality-checks.json)
  pass. No broad readiness claim: the full network guard still reports four
  diagnostics in untouched admin language/moderation clients, and nine accepted
  translation-inventory files differ from current sources. The validation did
  not overwrite those catalogs. The root compiler also reports an existing
  unrelated media generic mismatch; the app-owned compiler passes. These belong
  to the existing broader validation boundaries, not a new plan or media rewrite.
- Wrangler **4.149.0** packages the candidate successfully without upload.
  [Five actual local workerd HTTP checks](verification/c05-location-lookup-2026-10-11/workerd-local-http.json)
  pass: disabled endpoint, wrong origin, method/path and allowed preflight. This
  exercises the real local runtime, not authenticated hosted lookup or a live
  provider call. No public geocoder request was made in this turn.
- The build-9 APK hash remains
  `ecd55f7c9eeb745627d258ae2469a54fade1f1cf3c8e5fe17b7fe0660abe1b69`.
  No emulator was started, no account logged in, and no profile, consent or photo
  was changed. Local test server and temporary OAuth callback server have stopped.

### Exact Remaining Boundary

Cloudflare's dashboard session works, but Wrangler's credential is expired.
The normal renewal page offers User Read, Account Read, Workers Write and
Background Access, with a privacy-policy acknowledgement. A specific approval
was requested and **not yet received**; Authorize was not clicked. The temporary
request timed out without a new grant. The dashboard is retained for continuation.
No private token was copied from browser state and no protection was bypassed.

Next in the same C05/H08 remainder: approved renewal, scoped staging gateway
installation/hosted authenticated positive and negative tests, then pinning the
verified endpoint to staging and compiling/testing the mobile location change.
Only then continue the already approved hidden QA01's ordinary onboarding and
settings/draft/media/compatible-upgrade acceptance. No direct database fill,
new administrator, weakened profile requirement or production wiring is allowed.
The gateway is **not active**, and build 9 **does not contain these new changes**.
All older delivered portions and other named remainders remain delivered/open
as before. No schema, provider MFA, hosted admin, production, store, OTA,
commit or push change. PLAN and its existing admin snapshot remain local.

<a id="c05-city-hosted-11-october-2026"></a>
## C05/H08: Hosted City Lookup, 11 October 2026

This is the next delivery within the existing location/onboarding acceptance,
not a new scan or scope. It supersedes the preceding pending-authorization and
disabled-gateway notes only. The owner approved the scoped renewal by `Neste`.

### Cloudflare And Hosted Acceptance

- Normal Wrangler OAuth renewal completed. The generic `workers:write` scope
  was not sufficient for deployment, so it was replaced with the specific
  `workers_scripts:write` scope, within the approved Workers-only purpose.
  The other scopes are `account:read`, `user:read` and `offline_access`.
  Credentials remain encrypted with a Windows Credential Manager key. No
  browser credential extraction, Pages/DNS permission, MFA change or payment.
- The dashboard listed four existing applications and the free request limit.
  Only `kurdlove-city-staging` was added. Existing admin, beta, public and
  language applications were not deployed or configured by this operation.
- First deployment was disabled, version
  `e462a483-253d-4a6c-b7de-f7fae7208b16`. The public staging anon key, verified
  against project `jajzwkfwuoxkvisvznet`, was supplied through Wrangler stdin
  as one secret binding. No service-role or database credential is in the Worker.
- A hosted invalid-token test exposed a runtime redirect-mode incompatibility.
  A temporary isolated diagnostic returned only a fixed error category for a
  forged token, with no real credential or private location supplied. It was
  replaced by the canonical fix: manual redirect handling, rejecting all
  non-success responses without forwarding credentials. The diagnostic is no
  longer deployed. Two explicit redirect regression tests were added.
- Active canonical version: `c24a4b6b-50c3-4045-bd06-7f6305578e49`, source SHA-256
  `0d8f0c803f437dd2abd76305c9313bc4fab6a7d68cdb5b0545161f38f40ceccf`.
  Endpoint: `https://kurdlove-city-staging.lalo-peshawa.workers.dev/v1/city`.
  One SQLite Durable Object supplies the existing shared queue/cache/limits;
  this is not a Supabase migration. Preview URLs and Worker observability stay off.
- [Hosted acceptance](verification/c05-city-hosted-2026-10-11/verify-redirect-fixed.json):
  **20/20 PASS**, including a normal existing QA01 login, actual Stockholm city
  and coarse-coordinate lookups, identical repeat result, CORS, attribution,
  no-store, invalid/anon/missing-token rejection, input boundaries and logout.
  This was two fictional/public city queries, not reading the owner's GPS.
  Cache/queue/quota behavior is additionally covered locally; the hosted repeat
  response alone is not claimed to measure provider traffic or exhaust quotas.
- Read-only before/after database snapshots confirm the ten profiles, consents,
  photo counts, roles and hidden flags are unchanged; zero sessions/refresh
  tokens remain for all ten, and exactly one existing administrator remains.
  Four public HTTP response hashes/statuses match. The public legal route in
  that baseline is a 308 redirect, not a claimed HTML-content verification.
- [Independent readback](verification/c05-city-hosted-2026-10-11/independent-readback.json)
  confirms **186/186** local tests (61 location, 45 draft, 17 legal-locale,
  63 auth), app-owned typecheck, touched-file lint, current source identity,
  unchanged build 9 and [deployed bindings/version](verification/c05-city-hosted-2026-10-11/deployment-readback.json).
  Previous failed receipts are retained. Two initial harness attempts rejected
  an expected public-page redirect before any login; these were harness limits,
  not new application failures. No broader network/i18n gate is marked green.

### Isolated Mobile Candidate

The client now pins the verified endpoint and exact staging project. A different
project fails closed; production is not wired to this test gateway. The source
Worker config stays disabled by default; activation was an explicit staging
deployment override. Deploying that default config disables the gateway again.

[Build 10 source archive](verification/c05-city-hosted-2026-10-11/build10/source-archive.json)
starts from the exact delivered build 9 upload: **422/425 existing files are
unchanged**, with only onboarding, its Sorani text file and the isolated Android
version changed, plus two city helper/config files. The upload has 427 files.
The isolated candidate and active app pass their own typecheck. The build uses
the existing frozen signing credential, private-source-map uploads disabled,
the existing preview environment and no store submission or OTA publication.
Free quota was checked before submission: Android 9/15, estimated charge zero.

Build `7a2b0cfd-a3ad-46f0-b873-121211c8a1d9` finished successfully at
15:09:24 UTC. [APK/signature inspection](verification/c05-city-hosted-2026-10-11/build10/apk-inspection.json)
and [independent artifact readback](verification/c05-city-hosted-2026-10-11/build10/independent-artifact-readback.json)
both PASS. APK SHA-256:
`dbf2afa926b4ad30459239ed77f25262bb67a28e18bfb1b5d40ca67f9eacccdd`,
141,666,230 bytes, version 1.0.0 (10), package `com.kurdlove.app`, matching
existing signing certificate. All 427 uploaded files and 26 active source
controls match. The compiled bundle contains the staging gateway, progress
and attribution; backup/debug/OTA protections remain intact and no private
credential files or source maps are present. The Expo environment is unchanged.
Build 9 is byte-identical and remains installed. No emulator was started or
installation performed: **native city/permission acceptance is still pending**.

### Exact Remaining Boundary

Artifact verification is delivered. Next, install build 10 as a data-preserving replacement
and test the actual mobile city/permission flow, then continue the already
approved fictional hidden QA01 through ordinary onboarding and authenticated
settings/draft/media acceptance. Do not ask for the same QA fixture approval
again, fabricate completion, populate profile fields directly in the database,
or restart delivered legal/auth/encryption tests without a relevant change.
Physical/iOS, the postponed admin login and all other named C05/H08 remainders
stay open. No existing account/profile/consent change, new admin, production,
provider MFA, paid plan, hosted admin update, store, OTA, commit or push occurred.

<a id="c05-native-city-media-11-october-2026"></a>
## C05/H08 Native City And Media, 11 October 2026

This continues the existing approved hidden, fictional adult QA01 acceptance.
It does not restart completed authentication, consent or storage work.

### Build 10 Native Evidence

- [Replacement installation](verification/c05-city-hosted-2026-10-11/build10/install.json)
  upgrades 9 to 10 without uninstalling or clearing data. Package identity,
  UID 10150 and first installation time remain unchanged. Sorani remains selected.
- Ordinary QA01 sign-in reaches onboarding with the previously accepted current
  consents. Android's permission dialog remains visible until the test chooses
  approximate location, this time only. The emulator supplies no usable GPS;
  the manual fallback is shown. This is not physical GPS acceptance or proof
  of successful reverse geocoding on the emulator.
- [Manual city result](verification/c05-city-native-2026-10-11/manual-city-resolved.json)
  confirms the normal Stockholm, Sweden lookup. A full process restart retains
  the resolved city and three previously selected interests. No profile write
  is made by these local draft steps.
- The ordinary Android system photo picker selects the neutral QA01 internal
  test image, not a person's photo. The approved fictional adult birthday,
  gender, Sorani choice, friendship intent and clearly fictional introduction
  are entered through onboarding. No database completion backfill is used.
- [Actual Save failure](verification/c05-city-native-2026-10-11/photo-save-service-failure.json)
  leaves the selected image and draft visible. The read-only
  [server check](verification/c05-city-native-2026-10-11/server-failed-photo.json)
  confirms zero QA01 media assets, stored profile objects or photo rows;
  profile and consent digests remain unchanged. This failed native attempt is
  preserved and is not called a successful upload.

### Reproduced Media Defect And Local Fix

The installed React Native Blob implementation does not provide the browser's
`arrayBuffer()` method. Image signature inspection and profile-image hashing
used that method. A native-shaped Blob regression test first failed with
`TypeError: blob.arrayBuffer is not a function`. The installed Supabase Storage
SDK also explicitly requires ArrayBuffer instead of Blob/FormData for native
uploads. Both compatibility boundaries are addressed in the same media task:

- Shared byte reading retains the browser path and uses native FileReader with
  byte-length validation, a bounded timeout, cancellation and generic errors.
- Platform-specific upload bodies preserve browser Blob behavior while native
  storage sends the exact bytes as ArrayBuffer. Metadata and size limits remain.
- Existing pinned account checks run after asynchronous byte preparation,
  including resumed uploads. No policy, bucket, role or upload limit is weakened.
- [Targeted local results](verification/c05-city-native-2026-10-11/media-local-check.json)
  contain 490 passing behavioral cases across ten suites, plus the existing
  media integrity check and app-owned typecheck. Touched-file lint has no errors
  and one pre-existing array-type style warning in `storage.ts`. The regular
  media-check command now includes the new 15-case native byte regression suite;
  the existing 41-case recovery-scope suite also passes. These are local tests,
  not native upload acceptance.

### Candidate Boundary

[Build 11 source archive](verification/c05-city-native-2026-10-11/build11/source-archive.json)
starts from the exact build 10 archive: 422 of 427 existing files stay unchanged,
four media files and the isolated version number change, and three byte/body
helpers are added. The isolated candidate passes its own typecheck. One free
internal Android build is requested with the existing frozen signing and
unchanged preview environment. No private source-map upload, production
activation, backend change, hosted admin deployment, store submission or OTA.
Build `6fa9f8be-8405-4433-bc79-dce6c84dadb0` finished at 16:07:53 UTC.
APK SHA-256: `d047903a2994c731c4c9da7b165d7fef43140ddcaa301753f9a5e2cd8520a475`,
141,670,130 bytes. [Signature/manifest inspection](verification/c05-city-native-2026-10-11/build11/apk-inspection.json)
and [artifact readback](verification/c05-city-native-2026-10-11/build11/independent-artifact-readback.json)
PASS: matching signer, 430 archive files, 33 active source controls, no private
credentials/source maps and unchanged Expo environment. Free quota before the
one attempt was Android 10/15, estimated charge zero. The pre-install artifact
receipt intentionally says not installed; the later installation supersedes it.

### Native After-Test And Closure

1. [Build 10-to-11 replacement](verification/c05-city-native-2026-10-11/build11/install.json)
   retains the same UID and first installation. The existing session and Sorani
   draft reopen at Finish. Identity fields and local photo selections are not
   persisted by the existing draft contract, so the same approved fictional
   birthday/gender and neutral test image are entered again through normal UI.
2. The ordinary Save action now completes and navigates to swipe. Read-only
   [saved-state evidence](verification/c05-city-native-2026-10-11/server-saved.json)
   confirms QA01 is active/completed, score 85, with no missing required fields,
   one media asset, one Storage object and one profile-photo row. Optional
   education, ideal date, region and occupation remain unset. Visibility stays
   `none` in both profile and settings; `can_appear_publicly=false` and the
   internal-test flag remain. No admin publication or fabricated completion.
3. A [cold profile restart](verification/c05-city-native-2026-10-11/build11-cold-profile.json)
   shows the actual neutral test image, fictional introduction and Stockholm,
   Sweden. The PNG was visually inspected. No native error or draft-cleanup
   warning is observed. An empty swipe list is not a claim of matchmaking data
   acceptance for this hidden fixture.
4. Normal settings navigation works. Changing to the dark theme survives a full
   process restart; returning to the original theme also survives restart.
   The logout confirmation can be cancelled without leaving settings, then
   confirmed normally. [Cold welcome](verification/c05-city-native-2026-10-11/signed-out-after-restart.json)
   and [server after-state](verification/c05-city-native-2026-10-11/server-after.json)
   confirm all ten QA accounts have zero sessions/unrevoked refresh tokens.
5. [Independent final readback](verification/c05-city-native-2026-10-11/independent-readback.json)
   passes: 22 screenshot hashes, 430 archive files, 33 source controls and all
   account boundaries. The nine other profiles/consents and all current consent
   digests are unchanged; exactly one admin remains. QA01's approved fictional
   profile/photo data is the only new test content. `backendChanged=false` in
   the receipt means no backend code/schema/policy change, not unchanged test data.
   [Cleanup](verification/c05-city-native-2026-10-11/cleanup.json) stops emulator
   and ADB with data/build 11 retained; the old build-5 AVD metadata is unchanged.

### Exact Remaining Boundary

The manual city lookup, data-preserving replacement, normal QA01 onboarding,
profile-photo upload/readback, theme persistence and logout paths above are
delivered. **Next is the already planned remaining authenticated settings,
draft and interrupted-media recovery acceptance using this now-qualified
hidden QA01.** Do not recreate the fixture or rerun delivered onboarding as
unfinished work. Local regression coverage is not full native media recovery.
Physical GPS, physical devices/iOS and other named C05/H08 operational remainders
stay open; M1 is not closed.

Existing C02 native language review also retains the observed mixed-language
dating option (`to possibilities` in the Sorani label), birthday accessibility
labels and `Jan` month text in these captures. They are precise evidence under
the existing translation criterion, not a new scan/task or a claim of complete
native Sorani coverage. No production, provider MFA, backend code/schema/policy,
hosted admin deployment, store/OTA, commit or push changed in this step.

## C05 Native Settings Draft Recovery 11 October 2026

This continues the existing C05/H08 remainder with the already completed,
hidden adult QA01 fixture. Delivered city lookup, onboarding, photo acceptance,
theme persistence and prior storage evidence remain delivered. No new account,
administrator, public content, plan or scope is introduced.

### Reproduced Settings Failure And Narrow Fix

On Android build 11, a preference write during verified emulator network loss
left the sound control disabled and retained the previous `Settings saved`
notice. [The post-reconnect capture](verification/c05-settings-recovery-2026-10-11/settings-stalled-after-reconnect.json)
still shows the pending control more than three minutes after connectivity was
restored. A cold restart recovered the previously saved value. This reopens
only this reproduced settings path, not the previously delivered theme/logout
or onboarding tests.

Three client files change: explicit-token preference identity verification now
uses an isolated, non-persisting Supabase client with a ten-second deadline and
request cancellation; the account is pinned and rechecked before accepting the
identity; starting a new save clears the old result notice. This avoids holding
the shared authentication session lock while offline. Server token validation,
user matching, existing write queues, access rules and account-change guards
remain. No backend code/schema/policy or authentication requirement is changed.

[Local regression evidence](verification/c05-settings-recovery-2026-10-11/local-checks.json)
records 211 passing cases, app typecheck and touched-file lint. A separate
[real Supabase SDK check](verification/c05-settings-recovery-2026-10-11/real-sdk-check.json)
passes four controlled-transport cases: accepted response decoding, invalid
token rejection, cancellation after 10,002 ms and a successful fresh attempt.
These transport simulations are not live server or device acceptance.

### Signed Build And Native After-Test

The isolated candidate changes only three product files and its local version
number: [426 of 430 archive files are unchanged](verification/c05-settings-recovery-2026-10-11/build12/source-archive.json).
One free internal Android build, `7471269f-ca34-46d9-9e8f2e74b392`, finished at
17:05:11 UTC. Its APK SHA-256 is
`5d1522e48c97f020039f97b1df03619ef685bc0ce0803302f6db4bfa6157812e`.
[Signature and compiled configuration](verification/c05-settings-recovery-2026-10-11/build12/apk-inspection.json)
PASS, including staging binding, disabled backup/OTA, native process guard and
no private credential/source-map files. Expo environment and signing identity
are unchanged. [Replacement from build 11 to 12](verification/c05-settings-recovery-2026-10-11/build12/install.json)
preserves UID, first installation and application data; no uninstall or wipe.

The following actual native UI sequence passes in build 12:

1. Original Sounds=true is changed to false. The app acknowledges saving;
   [read-only server state](verification/c05-settings-recovery-2026-10-11/server-build12-saved.json)
   agrees. [Cold restart](verification/c05-settings-recovery-2026-10-11/settings12-cold-readback.json)
   retains false.
2. After a fresh successful save, both emulator network transports are disabled
   and Android reports no default network. A new write is rejected with
   [Could not save setting](verification/c05-settings-recovery-2026-10-11/settings12-offline-rejected.json),
   the control becomes usable, and its value rolls back to false. The old
   success notice is absent. The server remains at false. This native run
   returned the network error early; the ten-second stalled-request deadline
   is established by the separate SDK test, not falsely timed from this UI run.
3. Connectivity is restored. A [new attempt without restarting](verification/c05-settings-recovery-2026-10-11/settings12-retried.json)
   saves true; another cold restart retains the original true value. Push
   permission, account visibility, language and every other stored preference
   remain unchanged.

### Existing Draft Flows

Three normal native flows were tested on build 11 before the narrow settings
fix. Their cancel/discard logic is unchanged in build 12:

- Composer: cancelling Android's picker preserves typed text. Selecting the
  existing neutral QA image then cancelling the discard dialog preserves text
  and image. Confirming discard and reopening gives an empty composer with
  disabled submit. See [kept draft](verification/c05-settings-recovery-2026-10-11/composer-cancel-keeps-draft.json)
  and [discarded draft](verification/c05-settings-recovery-2026-10-11/composer-discarded.json).
- Support: cancel keeps the unsent synthetic message; confirmed discard clears
  it and leaves submit disabled. See [kept message](verification/c05-settings-recovery-2026-10-11/support-cancel-keeps-draft.json)
  and [discarded message](verification/c05-settings-recovery-2026-10-11/support-discarded.json).
- Edit profile: cancel preserves an unsaved synthetic bio; confirmed discard
  reopens the original bio. See [kept edit](verification/c05-settings-recovery-2026-10-11/profile-cancel-keeps-draft.json)
  and [restored original](verification/c05-settings-recovery-2026-10-11/profile-discarded.json).

No post, support submission or profile save was sent in these draft tests.
They establish same-session picker/navigation cancellation and deliberate
discard, not crash-persistent drafts or interrupted media upload recovery.

### Evidence Corrections And Closure

Early observations are retained, not rewritten as passing tests:
`settings-persisted` preceded a save acknowledgement; the initial attempted
network cut still had a default mobile network. `settings-offline-failure`
actually shows the old pending state, not successful error handling. Likewise,
`settings12-offline-pending` already shows the fast network rejection, not a
captured pending animation. The first build-12 cold-readback capture was tried
before the screen loaded and wrote no receipt; the later ready capture passes.

The first logout was followed by a premature force-stop. A welcome deep link
alone did not prove revocation: read-only verification found one QA01 session.
One bounded ordinary QA01 re-login and an uninterrupted normal global logout
cleaned it up. [Final server verification](verification/c05-settings-recovery-2026-10-11/server-after.json)
now shows all ten QA accounts with zero sessions/unrevoked refresh tokens,
unchanged profile/consent digests, original settings and exactly one admin.
QA01 still has one media asset/object/photo and zero posts; visibility remains
none. The [final cold welcome](verification/c05-settings-recovery-2026-10-11/final-signed-out-after-restart.json)
was captured only after this server-confirmed logout. The earlier welcome
receipt is retained as an incomplete observation, not the final logout proof.

[Independent readback](verification/c05-settings-recovery-2026-10-11/independent-readback.json)
PASS: 430 upload files, 36 controlled sources, 27 screenshot hashes, matching
APK/signature and exact final server state. [Cleanup](verification/c05-settings-recovery-2026-10-11/cleanup.json)
stops the emulator and ADB, retains installed build 12 and device data, and
confirms the old build-5 AVD's 19 file metadata entries are unchanged.

**Delivered:** this native preference save/restart/offline/retry path and the
three same-session draft cancel/discard paths. **Next:** the already named
interrupted-media upload/recovery remainder with the existing hidden QA01;
unproven crash/restart draft behavior and all other named C05/H08 operational
remainders stay open. Physical mobile/GPS and iOS acceptance are not claimed.
M1 remains open. No production, hosted admin, provider MFA, backend schema,
store, OTA, commit or push change. Plan and admin snapshot are local only.

<a id="c05-native-media-interruption-11-october-2026"></a>
## C05 Native Media Interruption, 11 October 2026

Scope: the existing C05/H08 native interrupted-upload remainder, using the
same hidden internal QA01 and its existing neutral test image. No new account,
admin, public content, product feature, schema, policy or cleanup job was added.
Previously delivered onboarding, settings and same-session draft tests remain
delivered. This is Android emulator evidence, not physical-device or iOS acceptance.

### Boundary And Candidate

The first normal-UI calibration finished the extra photo before process stop.
Two later external observations reached **after media asset registration but
before a new profile-photo row**, not the intended object-only boundary. These
are retained as [interrupt-boundary](verification/c05-media-interruption-2026-10-11/interrupt-boundary.json)
and [object-only-boundary](verification/c05-media-interruption-2026-10-11/object-only-boundary.json);
both honestly report `INTERRUPTED_OTHER_BOUNDARY`. The second filename is not
evidence that the desired boundary was reached. Cold restart retained committed
files and the existing active photos. The calibration photo was then removed
through ordinary edit-profile Save; the original photo remained active.

To make the early boundary deterministic, one isolated candidate adds a
one-shot pause immediately after successful Storage upload, before the metadata
write. It is restricted to Android package `com.kurdlove.app`, build 13, the
staging project, existing QA01, its own object path and `profile-photos`.
It records a nonsecret consumed marker before pausing. The encrypted pending
journal, actual upload and actual startup recovery code are unchanged.
No hook was added to ordinary app source. This is explicit fault injection in
a test binary, not a claim that an unmodified production binary was paused there.

[Source/archive evidence](verification/c05-media-interruption-2026-10-11/build13/source-archive.json):
96 targeted local checks pass (41 recovery-scope and 55 composer-recovery),
candidate TypeScript passes, 428 of 430 build-12 files are byte-identical,
only candidate app.json/storage.ts change and one candidate-only helper is added.
The inspected upload contains 431 files. Ordinary recovery sources are unchanged.

One free internal [EAS build 13](https://expo.dev/accounts/lallo/projects/kurdlove/builds/10f16f1f-01c0-49c5-a64d-287778237968)
finished. [APK inspection](verification/c05-media-interruption-2026-10-11/build13/apk-inspection.json)
confirms the existing signer, backup controls, nondebuggable package and disabled
OTA; no private credential file or source map is packaged. APK SHA-256:
`af7d17498ddeae74c919a69f50b1ca7084932e80b8eb89a4cf43ffd46dedbace`.
[12-to-13 installation](verification/c05-media-interruption-2026-10-11/build13/install.json)
preserves UID, first-install time, local data and the ordinary QA01 session.
No store submission, new signing credential, Sentry key or environment change.

### Actual Native Result

1. The restored profile has one original active photo. Ordinary Android picker
   selection adds the same neutral fixture locally; ordinary Save performs a
   real Storage upload. The [paused native screen](verification/c05-media-interruption-2026-10-11/controlled-paused-upload.json)
   shows the saving state. The [boundary receipt](verification/c05-media-interruption-2026-10-11/controlled-interrupt.json)
   proves four preexisting objects plus exactly one new 23,142-byte object,
   with no media asset or profile-photo row for the new object. Only then is
   the actual app process force-stopped, without data clearing or rooting.
2. The app is launched normally. Its unchanged startup recovery removes only
   that unlinked object. [Read-only server observation](verification/c05-media-interruption-2026-10-11/controlled-recovery.json)
   starts with five objects and ends with exactly the original four identities,
   timestamps, sizes and associations. The test observer never writes to the DB
   or calls Storage deletion. The original active photo is unchanged.
3. A second cold restart still shows one original photo and no native error.
   [Final object readback](verification/c05-media-interruption-2026-10-11/controlled-final.json)
   confirms the same four registered objects and a nonpublic storage bucket.

The read-only observer needed SQL enum/text and alias corrections, then explicit
timestamp/undefined-field normalization for persisted JSON comparisons. These
were test-helper corrections before the controlled upload, not product failures;
no failed observation was converted into a passing receipt. The earlier external
attempts are not counted as object-only recovery. Restored emulator network shaping
is checked separately; no host traffic interception or host network change was used.

### Final State And Remaining Boundary

[Final server state](verification/c05-media-interruption-2026-10-11/server-after.json)
matches all ten original profile/consent digests and QA01 settings, with zero
posts, zero QA sessions/unrevoked refresh tokens and exactly one admin. QA01 is
still hidden/internal and has one original active profile photo. **Three extra
23,142-byte neutral private test assets/objects remain registered**, including
one soft-deleted calibration profile-photo row. They are intentionally retained
under existing cleanup rules, not falsely reported removed. No broad purge,
retention activation or cleanup-job activation was performed.

[Independent readback](verification/c05-media-interruption-2026-10-11/independent-readback.json)
passes: 431 archived files, 39 unchanged ordinary source controls, 13 screenshot
hashes, both APKs/signature, 96 local checks and exact interruption/recovery state.
Normal logout completed before server verification and the final cold welcome.
[Cleanup](verification/c05-media-interruption-2026-10-11/cleanup.json) stops emulator
and ADB, restores network shaping, preserves installed diagnostic build 13/data,
and checks the old build-5 AVD's 19 metadata entries unchanged. The one-shot pause
has been consumed; this diagnostic APK is not a release candidate or physical-test handoff.

**Delivered:** native profile-photo object-only interruption and startup cleanup,
plus observed retention of already registered files across process restart.
**Next:** the already named unproven draft/process-restart behavior and remaining
media paths under the same C05/H08 criteria. Do not repeat the delivered profile
upload boundary, settings, onboarding or same-session cancel/discard tests.
No full-media-matrix, physical GPS/mobile, iOS or complete operational readiness
is claimed. Other named operational dependencies and C02 remain unchanged.
M1 remains open; only the existing PLAN and local admin snapshot are updated.
No ordinary product/backend code, schema/policy, provider MFA, production,
hosted admin, store, OTA, commit or push change.

<a id="c05-native-draft-restart-11-october-2026"></a>
## C05 Native Draft Restart, 11 October 2026

This bounded continuation covers transient, unsubmitted forms under the existing
C05/H08 restart boundary. It reuses installed diagnostic Android build 13 and
the existing hidden/internal QA01. No new build, account or product feature.
Previously delivered registration/onboarding persistence, settings, cancel/discard
and profile-photo interruption evidence remains delivered, without retesting it.

### Contract And Preparation

Source inspection distinguishes in-memory form state from durable recovery:
post/story, profile editor, support, normal event entry and service entry have
no automatic hydration of every unsent edit. Background/resume in the same
process must retain their current state. A full process restart opens a fresh
form, or reloads the saved profile. This is not crash autosave, and missing crash
autosave is not silently turned into a new requirement. The event journal only
applies to a pending submission; it is not normal title-field persistence.

[Preflight](verification/c05-draft-restart-2026-10-11/preflight.json) confirms
44 unchanged ordinary source files, including the five affected screens and
shared image/navigation hooks. The additional controls match the actual build-13
upload archive. Three targeted existing suites pass: creation drafts 67,
support drafts 40 and local-event recovery 80, **187 checks** in total.
These local tests are not substituted for native acceptance.

### Native Results

Each case was seeded through ordinary UI, captured, backgrounded with Android
Home, resumed through its actual launcher, captured again, then force-stopped
and normally relaunched. Background receipts verify the same process; cold
receipts verify replacement of that process. No Save, Publish or Submit was tapped.

| Flow | Tested draft | Background/resume | Full process restart |
| --- | --- | --- | --- |
| Post | Text and one neutral selected photo | Both retained | Empty text and no selected photo |
| Story | One neutral selected photo; no text field exists | Photo retained | No selected photo |
| Profile | Short bio only | Unsaved bio retained | Original saved bio reloaded |
| Support | Request details | Unsaved details retained | Empty details |
| Event | Title only; no submission/recovery journal created | Unsaved title retained | Empty title |
| Service | Provider name on step 1 only | Unsaved name retained | Empty name on initial step |

[Independent readback](verification/c05-draft-restart-2026-10-11/independent-readback.json)
checks exact text/photo UI markers, scenario ordering, process evidence, all
20 screenshot hashes/dimensions, zero captured JavaScript errors, unchanged APK,
44 ordinary sources and all 431 archived build files. The six resumed screenshots
were visually inspected for the entered fields and neutral selected image.
This is not an all-fields or all-screens design audit. Empty Android fields expose
their placeholders in accessibility text; the source defaults confirm they are
not saved sample values. [Action trail](verification/c05-draft-restart-2026-10-11/actions.ndjson)
records the bounded native actions.

Test-tool limitations are retained: the animated feed did not yield an idle UI
dump, so the settled composer was observed instead. An attempted nonexistent
story text field made no input; story is photo-only. A bounded search using an
incorrect logout selector was corrected using the observed Log Out control.
These were observation/selector issues, not app defects or passing failed tests.

### Final State And Exact Remainder

Normal logout completed before [final read-only server verification](verification/c05-draft-restart-2026-10-11/server-after.json)
and a final cold welcome. All ten profile/consent digests, QA01 settings and
media counts match [the baseline](verification/c05-draft-restart-2026-10-11/server-before.json).
Posts, stories, events and services remain zero; all QA sessions/refresh tokens
are zero and the existing administrator count remains one. Support Submit was
never tapped; no independent support-table comparison is claimed. The three
previously retained private neutral assets remain, without cleanup activation.
[Cleanup](verification/c05-draft-restart-2026-10-11/cleanup.json) stops emulator/ADB,
preserves installed data/build 13, verifies unshaped networking and unchanged
metadata for the old build-5 AVD's 19 files. No host security change or rooting.

**Delivered:** six specific transient-draft background/resume and cold-default
contracts, with no publishing or profile changes. These are no longer native
restart remainder. **Next:** unproven native durable chat-draft readback and
remaining media publication/recovery paths within the same existing criteria;
pending event-submission recovery remains distinct from this title-only test.
Do not repeat these six contracts or earlier delivered paths. Full media
recovery, physical mobile/GPS, iOS and the named operational dependencies remain
open. Diagnostic build 13 is not a frozen release/physical-test candidate.
No ordinary product/backend/schema/policy/provider-MFA, production, hosted admin,
store, OTA, commit or push changes. Same locked PLAN, M1 open, local snapshot only.

<a id="c05-native-chat-drafts-11-october-2026"></a>
## 11 October 2026: Native Chat Draft Readback And Recipient Isolation

This is the next bounded C05/H08 remainder, not a new scan or task queue.
The existing signed diagnostic Android build 13, preserved `C05Settings36`
emulator and hidden/internal QA01 were reused. One ordinary QA01 password login
was made; no administrator, new account, build, profile change or visibility
exception was introduced. Two existing AI-test recipients were identified by
[read-only metadata](verification/c05-chat-draft-native-2026-10-11/recipient-preflight.json).
No message, attachment, call, publication or profile save was attempted.

### Preflight And Native Results

[Preflight](verification/c05-chat-draft-native-2026-10-11/preflight.json) verifies
53 unchanged ordinary source files, the unchanged APK and four focused suites:
27 persistence, 87 encryption, 37 project binding and 67 route-recovery checks,
**218 passed**. These are source/local checks, not native account-switch or
ciphertext inspection. The nine added chat-source controls match the actual
build-13 upload archive; previous delivered controls remain preserved.

| Native contract | Result |
| --- | --- |
| Jwan draft, background/resume in the same process | Exact text retained |
| Jwan draft, full process stop and relaunch | Exact text restored |
| Open Ari while Jwan draft exists | Empty Ari input, no Jwan text |
| Ari draft, full process stop and relaunch | Exact Ari text restored |
| Return to Jwan after Ari restart | Original Jwan text, no Ari text |
| Clear Jwan through normal input editing and cold-restart | Empty input remains empty |
| Reopen Ari after clearing Jwan | Ari text remains intact |
| Clear Ari through normal input editing and cold-restart | Empty input remains empty |

[Independent readback](verification/c05-chat-draft-native-2026-10-11/independent-readback.json)
verifies exact recipient names and text in 13 passing composer captures,
scenario order, same-process resume and four chat process replacements.
All 16 screenshot files, including the retained partial-clear tool attempt and
two signed-out states, have verified hashes and 1080x2400 dimensions. Captures
have zero recorded JavaScript errors. The APK, 53 source controls and all 431
archived package files remain unchanged. Jwan's isolated draft, Ari's cold
readback and both cold-empty screenshots were also visually inspected; this
is not a whole-screen design review. [Native action trail](verification/c05-chat-draft-native-2026-10-11/actions.ndjson)
records the bounded operations.

The initial test helper moved to a line end, not the whole multiline text end;
its backspaces left ` send.`. That screenshot is preserved and is **not**
accepted as empty. Select-all removed the remaining text, but its first
assertion incorrectly compared the accessibility label with placeholder text.
A repeated hardware chord opened the Android launcher; no app error was
captured. Normal routing reopened the app. The final helper deletes both before
and after the caret and explicitly verifies the empty placeholder; Ari's clear
passed through that helper. A nonexistent logout selector was likewise replaced
with the observed `settings-row-log-out`. These are test-tool corrections, not
product-code fixes. Both final cold-empty captures independently pass.

### History Boundary, Not Full Chat Acceptance

Both recipients display `Could not load messages. Try again.`.
[Read-only installed-function and eligibility evidence](verification/c05-chat-draft-native-2026-10-11/history-boundary.json)
confirms that `beta_synthetic_profile_message_page` requires a real active
profile and that the installed predicate excludes internal test accounts.
QA01 is still internal/hidden, so this reader's prerequisite is false despite
completed onboarding and score 85. No native transport error payload was
captured; the installed contract explains why this fixture cannot establish
successful history access. No rule, role or visibility was weakened. The
baseline receipt's generic `eligible` field covers onboarding prerequisites,
not this stricter activity-reader predicate.

This closes only local native draft persistence, recipient isolation and
user-cleared empty readback. It does not claim successful history/send,
native cross-account/environment isolation, direct on-device ciphertext
inspection, pending submission, or attachment recovery. Existing local checks
and prior chat evidence are retained without being promoted to new native proof.

### Final State And Next Boundary

[Final server readback](verification/c05-chat-draft-native-2026-10-11/server-after.json)
matches [the baseline](verification/c05-chat-draft-native-2026-10-11/server-before.json):
all ten profile/consent records, QA01 settings and media counts are unchanged;
posts, stories, events, services, ordinary messages and synthetic messages are
all zero. Normal logout leaves zero QA sessions and unrevoked refresh tokens,
with one existing administrator. A subsequent cold launch shows welcome.
Three previous private neutral test assets remain, without broad cleanup.
[Environment cleanup](verification/c05-chat-draft-native-2026-10-11/cleanup.json)
stops emulator/ADB, preserves build 13 and device data, confirms restored
network shaping and unchanged metadata for 19 old build-5 AVD files.

**Delivered:** the native durable text-draft contracts above. Do not repeat
these, the six earlier transient draft contracts, or previously delivered
profile-upload/startup-cleanup, settings, onboarding and theme acceptance.
**Next in the same remainder:** unproven media publication/interruption/recovery
boundaries, starting with the local pending-event submission contract and its
actual native prerequisites. Hidden QA01 cannot establish successful activity
publication where the real-active-profile guard applies; do not change its
privacy to manufacture a pass. Full media recovery, physical mobile/GPS, iOS
and the named operational dependencies remain open. No ordinary app/backend,
schema/policy/provider-MFA, production, hosted admin, store/OTA or commit/push
change. Same locked PLAN, M1 open; snapshot update is local only.

<a id="c05-event-submission-boundary-11-october-2026"></a>
## C05/H08 Local Event Submission And Live Prerequisite, 11 October 2026

This continues only the pending-event remainder named by the preceding native
chat-draft delivery. No completed native draft, onboarding, settings or profile
upload boundary is reopened. No ordinary app or backend code changed.

### Joined Local Recovery Check

The new `scripts/event-submission-restart-check.cjs` executes actual event-form
callbacks and state initializers with the actual local recovery journal and
local event store. Reconstructed module instances share simulated disk and
device secrets; encryption uses Node AES-GCM. The fixture has no cover image.
This is **not** an operating-system restart, native-device storage inspection,
image-upload test or hosted publication.

[Joined results](verification/c05-event-submission-boundary-2026-10-11/event-submission-restart-check.json)
pass **27/27**: nine scenarios for each web/iOS/Android source branch. They cover
normal confirmation, interruption before and after the event write, failed
journal cleanup, failed journal retention, conflicting saved payload, temporary
read failure, duplicate confirmation presses, and account departure during a
pending read. Reconstructed forms retain the original attempt identity. Checks
do not resubmit automatically or create duplicates; conflicts and failures
preserve unresolved data. An explicitly confirmed absent event unlocks editing
and requires a separate submit action.

The first test-helper attempt could not extract array-binding state initializers;
it was corrected to use the TypeScript AST. It did not reproduce an app defect.
[Existing recovery results](verification/c05-event-submission-boundary-2026-10-11/local-event-recovery-check.json)
also pass **80/80**, giving **107/107** scoped checks. The new test is attached to
the existing `active-app:local-event-recovery-check` command and existing runner
step `local_event_recovery`; no new plan task or full-scan run was introduced.
Package-script integrity passes for 381 scripts across ten packages.

[Verification and source hashes](verification/c05-event-submission-boundary-2026-10-11/verification.json)
confirm all previous 53 app-source controls, four additional event-flow controls,
all 431 build-13 archive files and the same APK hash. No new build, emulator
session, login or screenshot was produced in this step.

### Live Staging Boundary

`CreateEventScreen` mounts `LocalEventRecoveryGate` only outside live mode. The
normal staging app uses live mode; archived build profile `c05-notice` extends
`preview`, with E2E auth disabled. Therefore, the local-journal checks above
must not be presented as successful live/native event submission. The live
`createLiveEvent` path inserts a pending-review event with public visibility.

[Read-only staging prerequisite](verification/c05-event-submission-boundary-2026-10-11/staging-prerequisite.json)
confirms the enabled `events_visible_organizer_guard` before insert/update,
its call to `require_real_active_profile`, and the installed predicate's
exclusion of internal test accounts. All ten existing QA profiles are internal,
hidden and ineligible as event organizers. Their profile/consent digests match
the previous native-chat final readback; all have zero events, sessions and
unrevoked refresh tokens. One existing administrator remains.

This was a read-only transaction rolled back after metadata and predicate
queries. **No authenticated insert or trigger execution was attempted.** No
profile, consent, role, policy or visibility was changed, and no QA account was
made public to manufacture a passing result.

**Delivered:** the joined local pending-event reconstruction contract and the
explicit live-fixture prerequisite. Do not repeat these checks as unfinished
native work or promote them to device/publication acceptance.
**Next in the same remainder:** still-unproven media upload/interruption/recovery
paths, starting with post/story media before publication where the existing
hidden fixture can be used. Successful live/native event submission remains
unverified until an eligible ordinary staging fixture is established without
weakening security or repurposing hidden internal QA. Full media recovery,
physical mobile/GPS, iOS and the other named operational dependencies remain
open. Production, hosted admin, provider MFA, stores/OTA and commit/push are
untouched. Same locked PLAN and task IDs; M1 open, admin snapshot local only.

<a id="c05-native-offline-media-11-october-2026"></a>
## C05/H08 Native Offline Photos And Story Recovery, 11 October 2026

This completes the bounded pre-publication offline paths named by the previous
remainder. The existing Android 16 emulator, unchanged diagnostic build 13,
hidden internal QA01 and previously approved neutral QA image were reused.
There was one normal password sign-in, no new build or ordinary app-code change.

[Preflight](verification/c05-media-offline-2026-10-11/preflight.json) verifies
65 app-source controls, 431 archived build files and the same APK. Relevant
local checks pass **135/135**: [composer image recovery](verification/c05-media-offline-2026-10-11/composer-image-upload-recovery-check.json),
[story upload recovery](verification/c05-media-offline-2026-10-11/story-upload-recovery-check.json)
and [direct story recovery](verification/c05-media-offline-2026-10-11/direct-story-recovery-check.json).
These source checks are regression support, not native acceptance by themselves.

### Native Results

| Path | Observed result |
| --- | --- |
| Post with neutral image and explicit test text | Offline submit shows upload error; exact text and photo remain and the button unlocks. |
| Same post, second offline submit | Same recoverable error; reconnect leaves the draft open and does not auto-publish. |
| Composer story with neutral image | Two offline attempts show upload errors, retaining the photo and usable submit button. |
| Composer story, reconnect | Draft remains; ordinary back/discard exits without publication. |
| Direct story from feed | Offline image selection/crop produces the existing uncertain-publication prompt and an unfinished-story notice. |
| Direct story, full process restart after reconnect | Unfinished-story notice remains; no automatic publication or server media write. |
| Cancel local recovery removal | Notice remains. |
| Confirm local removal and restart again | Notice is absent immediately and after a second full process restart. |

The [action trail](verification/c05-media-offline-2026-10-11/actions.ndjson)
records four composer submits guarded by disabled Wi-Fi/mobile data and no
active default network, plus the direct-story offline action. No online retry,
recovery-continue, profile save, message send or event/service submission was
performed. The post and composer-story drafts were discarded through normal UI;
the direct-story attempt was removed through its explicit local confirmation.

[Independent readback](verification/c05-media-offline-2026-10-11/independent-readback.json)
checks exact draft text, retained image controls, enabled submit buttons,
expected error messages, action ordering, two story process replacements,
unchanged source/archive/APK hashes and **20 screenshot hashes**. Nineteen
screenshots have capture receipts; one is screenshot-only coordinate grounding.
All receipted captures have zero occurrences of the selected JavaScript error
patterns. Post/story retained-image screenshots and all five feed recovery
states were visually inspected.

### Evidence Limits And Tool Corrections

The animated feed did not reach the UI-tree tool's idle condition on three
reads. Those attempts are not passing UI-tree evidence. The visible own-story
and local-removal controls were instead operated at screenshot-observed
coordinates. Five feed captures are explicitly marked visual-only; ordinary
form/dialog controls retain structured UI evidence. No app animation setting
or app source was changed to accommodate the tool.

Two setup assumptions were corrected before native work: the preflight reader
uses the existing test result schema, and the wrapper binds its PowerShell
directory explicitly. The first standalone screenshot exceeded the default
buffer; a fresh capture with an adequate buffer was used, not partial output.
Before/after helper hashes and corrections are preserved in the readback.
These are test-tool corrections, not reproduced product bugs.

This proves **offline failure before transfer and local pending-story removal**,
not a successful upload, a lost acknowledgement after server storage/metadata
commit, successful story resume/publication, or direct on-device ciphertext or
asset-identity inspection. The direct-story warning is preserved as observed;
its wording is not evidence that the story was actually saved remotely.

### Final State And Remaining Boundary

[Final server readback](verification/c05-media-offline-2026-10-11/server-after.json)
matches [the baseline](verification/c05-media-offline-2026-10-11/server-before.json):
all ten profiles/consents, QA01 completion/settings, media metadata and storage
digests are unchanged. There are zero QA01 posts, stories, events, services,
messages and post/story storage objects. All QA sessions and unrevoked refresh
tokens are zero; one existing administrator remains. Intermediate checks after
reconnect and story restart also show no automatic publication or media write.

[Cleanup](verification/c05-media-offline-2026-10-11/cleanup.json) stops emulator
and ADB, leaves no test listeners, restores networking, preserves build/data
and verifies unchanged metadata for 19 files of the old build-5 emulator.
The signed-out cold launch before cleanup shows welcome. Existing private
profile test assets are retained; no broad cleanup or account mutation occurred.

**Delivered:** these native offline composer failures/retries and direct-story
pending/removal restart boundaries. Do not repeat them as open work.
**Next in the same remainder:** post/story recovery after a file actually
reaches server storage/metadata, with a bounded non-publishing test and suitable
fixture. Successful live event/publication acceptance still requires an eligible
ordinary staging fixture; hidden internal QA must not be made public or security
weakened. Physical Android/iOS, full media recovery and the other named
operational dependencies remain open. No backend/schema/policy/provider-MFA,
production, hosted admin, store/OTA or commit/push change. Same locked PLAN and
C05/H08; M1 open and admin snapshot local only.

<a id="c05-content-media-hosted-11-october-2026"></a>
## C05/H08: Hosted Content Media Recovery, 11 October 2026

Continues only the active post/story server-commit recovery remainder. The
previous native offline/journal delivery remains complete within its stated
boundary. No new task, product change, full scan, deployment or publication.

### Prerequisites And Execution Boundary

[Read-only preflight](verification/c05-content-media-hosted-2026-10-11/preflight.json)
pins the staging project, two private storage buckets, 16 installed media/storage
policies and eight relevant functions. The media guard accepts an available
real profile, including the existing hidden internal QA01; the separate
real-active publication guard still excludes internal QA. No guard, profile,
role, consent or visibility change was required or performed.

The ordinary app source, actual app-installed Supabase SDK and ordinary QA01
password sign-in were used in a **Node test harness, not an Android runtime**.
The request allowlist permits only this test's exact owner/path/asset queries,
storage writes and metadata writes. No post/story/event publication endpoint
is permitted, and content publication modules are not loaded. Database access
is independently read-only. No service-role credential or database write
impersonation is used for uploads.

[Execution bounds](verification/c05-content-media-hosted-2026-10-11/execution-started.json):
three locally generated 128x128 neutral JPEG files, 364 bytes each, in the
existing test user's private storage. The harness consumes successful HTTP
write responses, withholds their acknowledgements and blocks subsequent
transport until the next explicit test phase. This models a lost reply after
commit; it is not an actual phone radio interruption.

### Delivered Server Boundaries

| Actual source path | File committed, acknowledgement lost | Metadata committed, acknowledgement lost | Recovery and second read |
| --- | --- | --- | --- |
| [Post composer](verification/c05-content-media-hosted-2026-10-11/post-composer-result.json) | One server file, zero assets; caller fails | Same file, one asset; caller fails | Same ID; no extra write or local image decode |
| [Story composer](verification/c05-content-media-hosted-2026-10-11/story-composer-result.json) | One server file, zero assets; caller fails | Same file, one asset; caller fails | Same ID; no extra write or local image decode |
| [Direct story upload](verification/c05-content-media-hosted-2026-10-11/direct-story-result.json) | One server file, zero assets; caller fails | Same file, one asset; caller fails | Same ID with empty local URI; no extra write or decode |

Each phase has an independent SQL count/size receipt. All six withheld replies
follow successful server writes. Recovery after metadata commit sends only
metadata reads. Exactly one storage write and one metadata insert occur per
case; there are no duplicate assets or files. Anonymous retrieval of each exact
neutral fixture is denied, without creating a signed or public URL.

The composers retain their existing in-memory attempt map; no composer crash
durability is claimed. Direct-story journal source is reloaded twice against a
retained in-memory web storage/encryption test adapter, with the local image
URI absent. This tests source-level journal reloading plus real hosted media,
not native storage/ciphertext or a real process restart. The journal is cleared
through its source API afterward. Successful story publication is not tested.

### Independent Readback And Final State

[Independent verification](verification/c05-content-media-hosted-2026-10-11/independent-readback.json)
checks all three cases, all nine server-phase receipts, six lost replies,
write counts and identity bindings. **135 relevant local checks pass**;
**67 ordinary source controls, 431 archived build files and the existing
build-13 APK** remain unchanged. The archive comparison explicitly excludes
only the two documented profile-upload diagnostic hook lines in `storage.ts`;
the resume branch is unchanged. No product fix or new build was needed.

[Fresh independent server readback](verification/c05-content-media-hosted-2026-10-11/independent-server-readback.json)
matches the expected end state: all ten QA profiles, consents and settings,
all previous media and profile photos are unchanged. Global content counts
are unchanged, all QA sessions and unrevoked refresh tokens are zero and
one existing administrator remains. Policies and private-bucket settings are
unchanged. The ordinary test login is explicitly signed out.

Three neutral private objects and their three committed metadata rows are
intentionally retained (1,092 bytes total). Member metadata deletion is not
granted by the installed policies; no elevated deletion or dangling-file
cleanup was forced. This is the sole expected server data addition, not
published content. The earlier four private profile objects remain untouched.
The emulator and ADB were not started and remain stopped.

Two harness assumptions were corrected without repeating uploads: the source
comparison accounts for the documented build-13 diagnostic hook, and the
readback converts PostgreSQL's bigint byte count before numerical comparison.
These are test-tool corrections, not application defects.

**Delivered:** hosted source/SDK reconciliation for post, composer-story and
direct-story uploads after both storage and metadata commit, with no content
publication. Do not repeat this hosted boundary or the earlier native offline
tests as unfinished work.

**Next:** on-device integration of these post/story recovery boundaries after
server commit, with a candidate-only stop before content publication and
without weakening access. Actual live publication/event acceptance still
requires a suitable ordinary staging fixture; hidden QA must not be made
public. Physical Android/iOS, full media recovery and all other named plan
remainders stay open. No schema/backend-code/provider-MFA/production/hosted
admin/store/OTA/commit/push changes. Same locked C05/H08, M1 open, admin
snapshot local only.

<a id="c05-content-media-native-11-october-2026"></a>

## C05/H08: Native Content Media Recovery After Server Commit, 11 October 2026

This continues the immediately preceding hosted source/SDK boundary. It does
not reopen the delivered offline, draft, profile-photo or settings tests.
The existing hidden QA01 member signs in normally to the pinned staging
project. No administrator or ordinary public fixture is created. Content
publication is deliberately stopped, both at the recovered-media return and
by an independent transport guard against posts, post-media links and stories.

### Isolated Diagnostic Build

The [corrected source preflight](verification/c05-content-native-2026-10-11/build14-corrected/source-preflight.json),
[source/archive controls](verification/c05-content-native-2026-10-11/build14-corrected/source-archive.json)
and [20 diagnostic checks](verification/c05-content-native-2026-10-11/build14-corrected/diagnostic-hook-checks.json)
bind the test-only helper to Android build 14, the staging origin and the
existing QA01 owner. At most three upload identities are accepted. Successful
storage and metadata responses are each withheld once, only after the server
has actually committed the write. Diagnostic state survives process restart;
the normal source files in the working app are not modified.

The first diagnostic [cloud build was canceled](verification/c05-content-native-2026-10-11/build14/build.json)
before installation. Review found that the probe's retry reset happened after
a preliminary media read, which could block the test's own retry. The reset
was moved before the composer/direct-story preliminary reads in the isolated
candidate, with four additional ordering checks. This was a test-instrument
correction, not a reproduced product bug. The canceled build is not counted
as native acceptance and was never installed.

The [replacement build](verification/c05-content-native-2026-10-11/build14-corrected/build.json)
finished, and [APK inspection](verification/c05-content-native-2026-10-11/build14-corrected/apk-inspection.json)
verified its signature, package, non-debuggable manifest, disabled backup/OTA,
publication fence and diagnostic boundary. Its signer matches build 13.
The [13-to-14 installation](verification/c05-content-native-2026-10-11/build14-corrected/install.json)
preserved UID and first-install time, without uninstalling or clearing data.
An old-marker name in the inspection wrapper was corrected before install;
the installed APK itself did not change.

### Actual Native Flow Results

All attempts used the same neutral QA image selected through the native
photo picker. They used normal member requests and installed access policies,
not elevated database writes. Each phase has an independent read-only
server receipt. These are candidate-injected lost responses, not radio-loss
tests or physical-device acceptance.

| Native flow | File saved, response lost | Metadata saved, response lost | Recovered boundary |
| --- | --- | --- | --- |
| Post composer | [One file, no asset](verification/c05-content-native-2026-10-11/post-object-server.json) | [Same file, one asset](verification/c05-content-native-2026-10-11/post-metadata-server.json) | [Same identities and row digests](verification/c05-content-native-2026-10-11/post-recovered-server.json); text and one selected photo retained |
| Story composer | [One file, no asset](verification/c05-content-native-2026-10-11/story-object-server.json) | [Same file, one asset](verification/c05-content-native-2026-10-11/story-metadata-server.json) | [Same identities and row digests](verification/c05-content-native-2026-10-11/story-recovered-server.json); selected photo retained |
| Direct story | [One file, no asset](verification/c05-content-native-2026-10-11/direct-object-server.json) | [Same file, one asset after full restart](verification/c05-content-native-2026-10-11/direct-metadata-server.json) | [Same identities after another full restart](verification/c05-content-native-2026-10-11/direct-recovered-server.json); no photo reselection |

The composers stay in the same native process. The direct-story flow actually
replaces the app process between phases, loads its native journal and requires
the user-facing Continue confirmation. It is not the earlier simulated
source/module restart. After recovery, the test deliberately throws before
publishing, so the normal upload/uncertain-publication alerts remain visible;
those alerts are expected here, not failed recovery results.

The [retained post](verification/c05-content-native-2026-10-11/post-retained.json)
and [retained story](verification/c05-content-native-2026-10-11/story-retained.json)
show unchanged text/photo selection and enabled retry. Both local drafts are
discarded normally. Direct story's separate recovery entry is removed through
the [native confirmation](verification/c05-content-native-2026-10-11/direct-local-remove-confirmation.json).
Its [absence after another cold restart](verification/c05-content-native-2026-10-11/direct-cleared-after-restart.png)
was visually checked. This removes only the device's unfinished-attempt entry,
not server media or published content.

### Independent Verification And Cleanup

[Independent readback](verification/c05-content-native-2026-10-11/independent-readback.json)
passes all three flows, nine server-phase receipts, six lost successful
responses, identity/row-digest bindings and exact native error/draft contracts.
It verifies **135 relevant local checks, 20 diagnostic checks, 67 unchanged
ordinary app-source controls, all 432 archived files and the installed APK**.
All **22 screenshots** have verified hashes, 1080-by-2400 dimensions and
nonblank pixels. Seventeen have native UI-tree evidence; five feed screenshots
are visual-only evidence and are not presented as UI-tree acceptance.
The readback helper was adjusted to accept the UTF-8 BOM in the existing
PowerShell AVD receipt, without modifying that original receipt.

The [fresh independent server snapshot](verification/c05-content-native-2026-10-11/independent-server-readback.json)
matches the final state: all ten QA profiles, consents and settings, prior
media/objects and profile photos are unchanged. Content counts remain zero;
all QA sessions and unrevoked refresh tokens are zero; one existing admin
remains. No role, visibility or policy changes were made.

Exactly three new private neutral image files and three metadata rows are
retained, totaling **66,613 bytes**. The seven previous media/assets and seven
objects are preserved. No privileged deletion or dangling-file cleanup was
forced. Candidate-only diagnostic records remain locally; the user-facing
unfinished-story entry has been removed. Build 14 remains a diagnostic
candidate, not a normal release or a frozen physical-test candidate.

Normal native logout is followed by server verification and then a
[cold signed-out welcome screen](verification/c05-content-native-2026-10-11/final-signed-out-after-restart.json).
[Cleanup](verification/c05-content-native-2026-10-11/cleanup.json) stops the
emulator and ADB with no remaining test listeners, preserves app data and
checks that the old build-5 AVD's 19 file-metadata entries remain unchanged.
No old-AVD content-hash comparison, wipe, root access or host-security change
is claimed or performed.

**Delivered:** native Android post, composer-story and direct-story recovery
after actual storage and metadata commits, including direct-story process
restarts, without duplicate rows/files or content publication. Do not repeat
this boundary or the earlier delivered hosted/offline/draft tests as open work.

**Next:** the already named full content/event acceptance needs an eligible
ordinary staging fixture and a normal candidate without these test fences.
Hidden internal QA must not be made public or granted weaker policies to get
a passing result. Physical Android/iOS, full publication/media acceptance and
the other named C05/H08 operational remainders remain open. No ordinary app
source, backend code/schema/policy, provider MFA, production, hosted admin,
store/OTA, commit or push change. Same locked plan and task IDs, M1 open;
admin status snapshot updated locally only.

<a id="c05-publication-fixture-11-october-2026"></a>

## C05/H08: Ordinary Staging Fixture And Normal Media Candidate, 11-12 October 2026

Started 11 October and completed 12 October in Europe/Oslo; machine receipts
use UTC timestamps. Evidence directory retains the original run date.

Continues only the eligible-fixture/normal-candidate prerequisite named in the
current C05/H08 remainder. Earlier native recovery, offline, draft, profile and
settings evidence remains delivered; none is restarted as an open task.

### Eligible Member Without Weaker Access

The [read-only preflight](verification/c05-publication-fixture-2026-10-11/preflight.json)
found no eligible ordinary member: the ten internal QA profiles deliberately
fail the real-author guard, one existing ordinary member is incomplete, and
the only other eligible account is the existing superadmin. None was repurposed.

One new, explicitly fictional disposable staging member was created with a
random reserved `@qa.invalid` address, run marker and random password.
The privileged Auth endpoint was used only for that exact member creation
and test-address confirmation, following the existing disposable-member
procedure. It was not used for profile, media, consent or content writes.
No administrator, role grant, policy exception or existing-account change.

[Ordinary source/SDK setup](verification/c05-publication-fixture-2026-10-11/source-onboarding.json)
uses nine actual app source modules, including the legal-consent,
profile-update, completion and private-photo-resolution code. Normal member
access performed **27 successful bounded requests**. Own-photo setup uses
the installed ordinary legacy upload/metadata/reference contract, not native
image-picker acceptance. All SQL inspection remained read-only.

The fixture has fictional adult data, active catalogue interests, a declared
test location and one locally generated neutral **128-by-128 JPEG, 364 bytes**.
Its visibility was set to `none` before completion. App source reports
**score 81, no missing required fields and cannot appear in swipe**.
Five current app policy test-consents were recorded honestly as web/source
fixture setup, not a native consent run or provider-terms acceptance.

[Independent database readback](verification/c05-publication-fixture-2026-10-11/independent-readback.json)
confirms active ordinary membership, normal author eligibility, hidden dating
visibility, real stored photo/location/interests and current app consents.
It also verifies **zero sessions/refresh tokens**, one existing administrator,
unchanged prior profiles/QA consents/settings and prior QA media/photos,
unchanged global content counts, and exact equality of **24 policies,
55 triggers and 41 function definitions** plus the recorded columns/foreign keys.
The verifier normalizes PostgreSQL bigint byte counts before comparison;
this was a test-helper type adjustment, not an app or database defect.

There are now 13 staging Auth accounts: the 12 original accounts plus this
one disposable member. No post, story, event, service or message was published.
Two permitted and fifteen rejected local boundary checks cover another owner,
real-address creation, admin metadata, visibility changes, unknown RPCs,
external hosts, unrelated files and content endpoints.

### Signed Candidate Without Media Fault Injection

The [isolated candidate receipt](verification/c05-publication-fixture-2026-10-11/normal-candidate.json)
verifies all 432 build-14 archive files and 74 current product-source controls.
The new 430-file package excludes the two media interruption helpers and
restores five files from ordinary app source. The only remaining package
change is isolated Android build number 14 to 15; 424 files are byte-identical.
The candidate passes TypeScript checking. Focused lint has zero errors and
one existing array-type style warning in ordinary `storage.ts`; it was not
silently fixed or presented as warning-free. Existing staging/Sentry/native
diagnostic probes and backup/process protections are preserved, so this is
**normal media transport**, not a frozen release candidate.

[Build 15](verification/c05-publication-fixture-2026-10-11/build15/build.json)
is one finished internal Android build using the existing frozen signing
credentials. The uploaded 430-file inventory exactly matches the prepared
candidate. Preview environment values and all 74 ordinary source controls
remain unchanged. No private Sentry upload key or source-map upload was used.

[APK inspection](verification/c05-publication-fixture-2026-10-11/build15/apk-inspection.json)
cryptographically verifies the same signing identity, package/version,
non-debuggable build, disabled backup/OTA, backup/extraction rules and compiled
native storage guard. It confirms that both media-pause markers and the
content-publication recovery fences are absent from the actual compiled
bundle. Private credential files and source maps are absent.

The [final independent readback](verification/c05-publication-fixture-2026-10-11/final-readback.json)
binds the APK, all 430 upload/candidate files, 74 unchanged product sources,
fixture/server state and unchanged provider environment. The exact fixture
password and privileged key are absent from the evidence, upload and every
expanded APK entry; private values are supplied only through a local pipe,
never logged or written to the scan report.
The old build-14 APK is hash-preserved. **Build 15 is not installed yet**;
neither emulator nor ADB was started.

Expo now reports **15/15 free Android builds used**, estimated extra cost zero.
No paid build or subscription was started. Further cloud builds must not be
silently submitted beyond this free limit; the current signed candidate can
be used for the next native acceptance.

### Retention And Exact Next Boundary

The one fictional member, five test-consents, ordinary onboarding rows and one
neutral private photo/asset/reference are deliberately retained for the next
bounded test, then require scoped cleanup under this same task.
Its password remains in the Windows keyring; the exact run/owner/object
receipt is local under `tmp/c05-publication-fixture-private-20261011.json`.
Do not rerun account creation or create another fixture. Revalidate the
existing run marker and owner before using or eventually removing it.

**Delivered:** eligible hidden ordinary staging fixture and signed Android
candidate without injected media failures/publication stops.
**Next:** data-preserving 14-to-15 installation, native full post/story/event
submission and readback with this exact member, then bounded content/fixture
cleanup and logout. Eligibility/source setup and compilation do not prove
native publication or physical/iOS acceptance.

No ordinary product-code edit, schema/policy/provider-MFA change, production,
hosted admin, store/OTA, commit or push change. The one scoped staging member
and its own fixture data are the intentional server changes. Other named
C05/H08 operational, physical/iOS and language remainders stay open. Same
locked plan and task IDs, M1 open; admin snapshot updated locally only.

<a id="c05-publication-native-12-october-2026"></a>
## C05/H08: Native Publication, Feed Image Fix And Android Transition Blocker, 12 October 2026

This continues the existing full publication criterion with the exact hidden,
ordinary staging member from the previous section. No new fixture/admin,
scope expansion or broad rescan. Dates in JSON are UTC on 11 October; the
local Oslo date is 12 October.

### Native Work Delivered

[Installation](verification/c05-publication-native-2026-10-12/install.json)
upgrades the existing C05Settings36 API-36 emulator from build 14 to signed
build 15 without uninstall/wipe. UID 10150 and first-install time are unchanged.
The old build-5 AVD was not started. This is Android emulator evidence,
not a physical phone or iOS acceptance. Build 15 has ordinary media transport
without the two earlier interruption/publication fences, but still contains
other diagnostic probes and is not the frozen release candidate.

The member signed in through the native UI and used the ordinary photo picker
with the existing neutral QA01 test image, containing no real person:

- One post with one private image, then successful native post-detail readback.
- One composer story and one direct feed story, including the Android crop
  step, with both own images subsequently displayed in the native viewer.
- One explicitly fictional Stockholm event, capacity two, with a private
  cover image. It was saved once with `pending` status, not approved, and was
  subsequently opened and removed through the native event UI.

[Post](verification/c05-publication-native-2026-10-12/server-post-submitted.json),
[both stories](verification/c05-publication-native-2026-10-12/server-direct-story-confirmed.json)
and [pending event](verification/c05-publication-native-2026-10-12/server-event-submitted.json)
were independently read from the staging database in read-only mode.
The settled visual evidence is
[post detail](verification/c05-publication-native-2026-10-12/post-detail-readback.png),
[composer story](verification/c05-publication-native-2026-10-12/composer-story-readback-reopened.png),
[direct story](verification/c05-publication-native-2026-10-12/direct-story-readback-settled.png)
and [pending event](verification/c05-publication-native-2026-10-12/event-pending-readback.png).

### Reproduced Feed Defect And Source Fix

The [native feed](verification/c05-publication-native-2026-10-12/post-feed-readback.png)
showed the new post without its image, while its detail showed the image.
`fetchLiveFeedPosts` read private asset rows without resolving signed URLs.
Only that client path in `rork-2026-main/expo/lib/api/social.ts` now reuses
the existing `fetchSupabaseMediaAssetMap` helper. No public bucket, permission,
schema or backend change is used to work around the missing image.

The new `scripts/feed-signed-media-check.cjs` runs actual client source with
isolated fixtures: 14 tests cover author/pagination/tag/liked feeds, detail
consistency, external/legacy references, absent/deleted/denied assets, query
and signing failures, signed-out access and a failing old-code counterfactual.
It is wired into the existing settings/account validation chain.
[Validation](verification/c05-publication-native-2026-10-12/validation.json)
also passes 16 pagination, 47 publication-recovery and 13 social-profile
tests: **90 behavioral tests total**, plus script syntax, active Expo
typechecking and changed-source lint (zero errors or warnings).

[Actual-source staging readback](verification/c05-publication-native-2026-10-12/sdk-read-verified.json)
uses the same ordinary member and public client, not a privileged bypass.
The old build-15 source reproduces the absent feed URL; the corrected source
returns a signed image, matching detail, with HTTP 200 and 23,142 bytes.
Both story image URLs return HTTP 200 as well. All 43 scoped requests succeed;
the independent SDK session is signed out. **This source fix is not compiled
into the installed build 15, so native acceptance of the fix remains open.**

### Android Blocker And Evidence Limits

Immediately after event submission, Android terminated the app with a
[recorded Fabric view-parent crash](verification/c05-publication-native-2026-10-12/event-native-crash.txt):
`addViewAt` / `The specified child already has a parent`. The event was
already saved once; reopening after restart showed the correct pending
event and cover. This is not proof that the transition is fixed. Its root
cause is not established; no speculative broad UI change was made.

This is a reproduced defect inside C05/H08 full event publication acceptance,
not a new task. The earlier local submission/recovery contracts remain
delivered, but do not cover this native rendering failure.

Animated feed/story screens did not yield idle UIAutomator trees; their
screenshots are visual evidence only. The first composer-story readback had
already advanced to another story; only the explicitly reopened own story
is counted. The initial direct-story/event-reopen screenshots show loading,
not successful media display. The first direct-story server receipt preceded
crop completion; only the later confirmed receipt proves two stories.
The first SDK read helper missed a read-only `story_views` allowlist entry;
that test-harness limit was corrected, then the full read rerun. The first
final-check helper incorrectly assumed social.ts was among the prior 74
controls; it was instead in the separate candidate inventory. The corrected
check confirms all 74 controls unchanged and separately hashes social.ts.
Neither helper issue is counted as a product defect or silently made green.

### Cleanup, Retention And Current Remainder

The event was soft-deleted through native UI. Ordinary client functions then
[soft-deleted only the exact test post and two stories](verification/c05-publication-native-2026-10-12/sdk-cleanup.json).
No global cleanup, hard delete, automatic expiry or private-file removal is
claimed. Four additional private test assets/files, 71,791 bytes total, remain
with their references under the existing deletion contract. The original
private profile image, hidden member and five consents remain for the bounded
native fix/retest, with the password kept in the Windows keyring.

[Final server readback](verification/c05-publication-native-2026-10-12/server-after.json)
confirms all four test content rows soft-deleted, original profile/QA media
digests unchanged, no extra services/messages, one administrator and zero
fixture/QA sessions or refresh tokens. The welcome screen persists after
a server-confirmed logout and cold restart.
[Runtime cleanup](verification/c05-publication-native-2026-10-12/cleanup.json)
stops emulator and ADB with device data/build 15 preserved and no test listeners.

[Independent final verification](verification/c05-publication-native-2026-10-12/final-verification.json)
binds the APK, unchanged 430-file candidate, 74 unchanged baseline controls,
the separate corrected social.ts hash, 15 screenshot hashes, readback,
logout and cleanup. Text evidence is checked for the exact fixture password
and token-like values; no credential is included in the receipt.

**Delivered:** data-preserving installation, actual post/two-story/pending-event
storage and settled native readback, source/staging feed-image fix and bounded
cleanup. **Next:** isolate/fix the recorded Android event transition failure,
then install/retest that correction and the feed-image fix with the retained
fixture. Do not repeat delivered recovery/onboarding/settings or create a new
fixture. Full native publication acceptance is not complete. Android free
cloud quota remains 15/15 used; no paid build was started or authorized here.
Physical Android/iOS, release-probe removal and all other named plan remainders
remain open. No provider MFA, schema/policy, production, hosted admin, store,
OTA, cloud build, commit or push change. Same locked plan; M1 remains open and
the generated admin status is local only.

<a id="c05-event-transition-12-october-2026"></a>
## 12 October 2026: Isolated Android Event Transition And Source Candidate

Same locked **C05/H08**, continuing only the concrete build-15 event crash
and the already delivered feed-image source correction above. No new scan,
new fixture, task ID or scope. UTC receipts are late 11 October; the local
Europe/Oslo date is 12 October.

### Native Reproduction

The unchanged build 15 was started on the same retained C05Settings36 emulator.
The hidden ordinary staging member was used through normal native login.
One fictional event without a cover image was submitted first with emulator
network access disabled. [The offline result](verification/c05-event-transition-2026-10-12/offline-error.json)
shows a normal error and retained draft, with no fatal native log and
[no new content or media](verification/c05-event-transition-2026-10-12/server-offline-recovered.json).
Networking was restored before the explicit retry.

The same submission with networking available saved exactly one pending event,
then [reproduced the fatal view-parent error](verification/c05-event-transition-2026-10-12/online-log.txt).
This reproduces the earlier crash **without image upload** and narrows the
affected boundary to successful submission/navigation, not the offline error
path. It does not by itself prove the exact native view being reparented.
The saved pending event [reopened after the crash](verification/c05-event-transition-2026-10-12/recovered-pending.json).
It was never approved or promoted to a public event.

The source used `router.replace()` and then immediately cleared saving state
in `finally`, changing the outgoing form during its removal transition.
An [upstream react-native-screens report](https://github.com/software-mansion/react-native-screens/issues/4677)
describes the same Android/Fabric error when a loading view changes while its
screen exits. This is supporting evidence for the candidate mechanism, not
proof that KurdLove's native crash is fixed or that all versions are affected.

### Scoped Correction And Tests

Only `app/create-event.tsx` product code changed in this step. A successful
saved exit now keeps the submission guard and loading tree stable until
unmount, covering live success, confirmed-write hydration failure, local
success and saved-local-event recovery. Failed submission and synchronous
navigation failure still release the guard; stale-account completions remain
inert. Image-reader release still runs. No animations, native libraries,
backend rules or unrelated screens were changed.

[The focused suite](verification/c05-event-transition-2026-10-12/checked-focused-checks.json)
passes **511 checks**: 67 draft safety, 98 event hydration, 12 new exit guards,
27 restart, 96 event/service upload recovery, 28 local publication, 34 local
cover, 80 local recovery, 55 composer upload recovery and 14 feed signing.
The new regression detects the old late-unlock behavior with a counterfactual
and is included in the existing event-hydration package command.

Existing success assertions were updated to require a single navigation and
a retained guard, not a second navigation from an outgoing form. Recovery
tests now explicitly prepare an unresolved navigation before exercising
account departure or duplicate checks. An older upload-recovery test needed
its missing language-pack lookup fixture; the actual language code was not
changed. The failed test outputs are retained and superseded by the named
`checked-` outputs; no failed product behavior is silently counted as passed.

### Candidate And Build Boundary

An isolated [candidate 16](verification/c05-event-transition-2026-10-12/candidate.json)
contains the event correction and earlier `social.ts` feed-image fix. Of its
430 packaged files, 427 match candidate 15 exactly; only those two sources
and the isolated Android version number differ. The older candidate remains
byte-identical. Active app configuration is unchanged, and 75 current source
controls are hash-bound.

[Candidate preflight](verification/c05-event-transition-2026-10-12/candidate-preflight.json)
passes full app TypeScript, lint for both changed sources and Android prebuild.
The generated manifest preserves disabled backup and the existing extraction
rules. The Sentry plugin reports missing organization/project configuration;
automatic upload is disabled and no Sentry key or private signing key was
read or transferred. Other previously approved diagnostic guards remain;
this is not a release candidate.

**No new APK was compiled or installed.** The inspected local SDK has Java 17
and Build Tools 36, but no installed Android platform, NDK or CMake directories.
The cloud free quota was last verified at 15/15; no new cloud build, paid build,
subscription or key download was attempted. Next is the local compiler/signing
prerequisite work, then data-preserving installation and a bounded native
event-transition/feed-image retest with the same fixture. Prebuild and source
tests are not substitutes for that installed acceptance.

### Cleanup And Evidence Limits

The single newly added pending event was removed through its native owner UI.
[Independent readback](verification/c05-event-transition-2026-10-12/independent-readback.json)
confirms only its `deleted_at` changed during removal; all earlier fixture
content, profile, consents, prior profiles and QA media remain unchanged.
No new file was uploaded: the existing five private assets/files remain.
There is no active fixture content, no remaining fixture/QA session or refresh
token, and exactly one existing administrator.

A server-confirmed logout was followed by a cold welcome restart.
[Cleanup](verification/c05-event-transition-2026-10-12/cleanup.json) confirms
emulator/ADB stopped, no test listeners, retained device data/build 15 and
unchanged metadata for all 19 files of the unused earlier emulator. Seven
screenshots are hash-bound; two are visual-only, not accepted UI trees.

[Credential-value verification](verification/c05-event-transition-2026-10-12/evidence-privacy.json)
checks all 49 text evidence files for the exact fixture password, JWT values
and private-key markers, with none found. The original build-15 APK hash is
unchanged. This is not a claim that the evidence contains no fictional test
identifiers or that a full secret audit was repeated.

The first login helper stopped because the auth form was not ready, before
credential entry. A recoverable logged-out render warning earlier in the
captured log is not used as the event-crash diagnosis. Two local helper
startup issues (an ESLint export path and a PowerShell wrapper path) were
corrected before their successful runs; no app change followed from them.

**Delivered here:** isolated native reproduction, scoped source candidate,
511 passing regressions, candidate type/lint/prebuild, preserved baselines and
native cleanup. **Still open:** installed proof that the event crash is gone
and the feed image displays, then the already named C05/H08 remainders and
physical Android/iOS acceptance. Previous completed portions remain delivered.
No backend code/schema/policy, provider MFA, production, hosted admin, store,
OTA, cloud build, commit or push change. Same locked plan; M1 remains open.

<a id="c05-android-local-build-12-october-2026"></a>
## C05/H08: Local Android Build And Installed Fix Retest, 12 October 2026

This delivery supersedes the missing-build and installed event/feed retest
remainder directly above. It does not reopen the previously delivered 511
regressions, recovery, onboarding or story flows. Same locked C05/H08; M1 is
still open. The later layout finding belongs to the existing mobile acceptance
criterion, not a new scan or task.

### Local Build And Signing

The isolated SDK now contains Android platform 36, NDK 27.1.12297006 and
CMake 3.30.5 alongside the existing JDK 17 and Build Tools 36. No global SDK,
provider security, paid subscription or cloud build was changed. The previous
free cloud limit remains 15/15; no paid fallback was invoked.

[Successful local compilation](verification/c05-android-local-build-2026-10-12/build-03.json)
completed in 15 minutes 41 seconds. Gradle, native compile pools and Metro were
bounded to two workers. Attempt 01 was deliberately stopped when unconstrained
native compilation made the PC sluggish; attempt 02 failed in helper JVM
argument quoting. The Java wrapper invocation fixed that helper error. Both
earlier logs are retained and are not presented as application defects.
Release checks passed, and Sentry upload was explicitly skipped.

[Signing receipt](verification/c05-android-local-build-2026-10-12/signing.json)
binds version 16, package `com.kurdlove.app`, to the existing Expo certificate
`62a0412fa350e86ea7e6a0efcd9195f095ec11a2705c0d4560b4de66e31119df`.
The existing key was read through the authenticated Expo API, briefly written
to a user-and-SYSTEM-only protected local directory and removed in `finally`.
No private key/password was written to Git, app configuration or the evidence.
Two ACL-helper startup attempts stopped before private file creation because
Windows PowerShell 5 could not load its security module; the bundled PowerShell
7 verified the same restricted ACL and completed signing. No provider key or
credential was created or rotated.

The signed APK hash is
`e795c4f50158cb0cf3471335856b513ac8b99166dc18f716b41d017b68c427d2`
(72,923,526 bytes). This is an **x86_64 emulator test APK, not a physical-phone
or store package**. All 38 permissions, backup restrictions and non-debuggable
release settings were preserved; signature and 16 KB ZIP alignment passed.
Source maps were not uploaded. Existing diagnostic guards remain, so this is
not a frozen release candidate.

[Bundle audit](verification/c05-android-local-build-2026-10-12/bundle-audit.json)
verifies all 430 candidate files, 340 mapped code/JSON sources and exact
Hermes bundle identity inside the signed APK. Both scoped fixes are present.
Asset registry stubs in source maps are not treated as original asset bytes.
All 75 active source controls and the prior build-15 APK remain unchanged.

[Data-preserving installation](verification/c05-android-local-build-2026-10-12/installed.json)
replaces 15 with 16 on C05Settings36 while retaining UID 10150, the original
installation date and app data. No uninstall, wipe, new fixture or old build-5
emulator start occurred.

### Installed Native Results

The existing hidden ordinary staging member signed in through the normal app.
One fictional event without a cover was submitted for review. The automatic
transition opened the correct pending-event detail and retained PID 2119.
[Pending detail screenshot and UI tree](verification/c05-android-local-build-2026-10-12/event-transition-pending.json),
[server confirmation](verification/c05-android-local-build-2026-10-12/server-event-confirmed.json)
and scoped native logs agree: one new pending row, no duplicate, no fatal
exception and no process restart. The old build-15 transition crash is therefore
resolved within this reproduced Android emulator path. The event was then
soft-deleted through the owner's native confirmation dialog.

One fictional feed post used the existing neutral three-colour test image from
Android's photo picker. It was submitted once. The image is visibly rendered
[after publication](verification/c05-android-local-build-2026-10-12/feed-photo-after-submit.png)
and [after full app restart](verification/c05-android-local-build-2026-10-12/feed-photo-restart-loaded.png).
Both captures have matching blue/yellow/red pixel samples. These feed captures
are **visual evidence, not accepted accessibility-tree evidence**. The first
restart capture shows loading placeholders and is retained, not counted as the
loaded-image result. Actual ordinary-member SDK readback also confirms the
same signed image in feed/detail (HTTP 200, 23,142 bytes).

The new post was soft-deleted through the ordinary member API. No story test
was repeated. One additional private neutral asset/file remains under existing
retention rules; no forced storage deletion was performed.

### Concrete Layout Remainder

[Observed button placement](verification/c05-android-local-build-2026-10-12/event-tap-visibility.png)
shows the create-event submit button at native bounds `[42,2212][1038,2338]`
while Android's system navigation starts at y=2274. Its centre is obscured.
An ordinary scroll did not reveal it further. The initial centre tap was
intercepted; a server snapshot proves that it created no event. A fresh-tree
tap within the visible part then produced exactly one submission. This is not
a duplicate request or a claim that the layout is fixed.

**Next within C05/H08:** correct and verify the create-event bottom/safe-area
placement after keyboard dismissal, including three-button navigation. Use
the existing local toolchain and preserved fixture/build; do not restart the
completed publication, recovery or full-source scans. The event transition
and native feed-image fixes remain delivered. Other previously named native,
physical Android/iOS, operations and language remainders remain unchanged.

### Cleanup And Independent Readback

[Final verification](verification/c05-android-local-build-2026-10-12/final-verification.json)
confirms the exact two new content rows are soft-deleted, every previous
fixture row/object and other profile/QA-media baseline is preserved, the
fixture remains hidden, and exactly one administrator remains. All fixture
and QA sessions/refresh tokens are zero. A server-confirmed logout was followed
by a successful cold welcome restart. One early capture ran before the screen
was ready and failed its marker assertion; the later accepted capture is the
only restart acceptance. No application change followed from this helper timing.

[Shutdown receipt](verification/c05-android-local-build-2026-10-12/cleanup.json)
confirms emulator/ADB stopped, no test listeners, build 16/data retained and
unchanged metadata for the 19 files in the unused older AVD. Nine screenshots
are hash-bound; five have accepted UI trees and four are visual-only. The 45
text evidence files present before the final receipt were checked for the
exact fixture password, JWTs and private-key markers with none found. The
temporary signing directory is empty. This is a bounded credential-value
check, not a claim of a repeated full security audit.

No active product source, backend code/schema/policy, provider MFA, production,
hosted admin, store, OTA, paid/cloud build, commit or push was changed in this
build-and-retest step. Only the existing plan, report and local admin snapshot
are updated. Physical-device and iOS acceptance are not claimed.

## C05 Event Safe Area, 12 October 2026

<a id="c05-event-safe-area-12-october-2026"></a>

**Result: delivered within C05/H08, Android emulator only.** This closes the
specific create-event footer overlap documented in the build-16 section above.
The already accepted event submission transition, feed image, recovery and
settings work is not reopened. No new task, broad scan or release acceptance
is implied.

### Reproduction And Scoped Correction

[Original overlap](verification/c05-event-insets-2026-10-12/before-overlap.json)
and its screenshot show the build-16 button at `[42,2212][1038,2338]`, while
three-button system navigation starts at y=2274. Refocusing capacity reproduced
an active input connection with no visible soft keyboard, hidden app navigation
and insufficient bottom reserve.

The event form now reserves at least the native bottom inset when app navigation
is hidden. Its native date/time picker dismisses the input first and reserves
the system inset below the options. A first installed candidate fixed this
case, but the [visible-keyboard screenshot](verification/c05-event-insets-2026-10-12/after-soft-keyboard.png)
showed that Android's real keyboard still covered the form despite valid-looking
app accessibility bounds. That candidate was not accepted as the final fix.

The second revision explicitly opts this event form into the existing
`KeyboardAvoidingFrame` padding behavior and measures its window offset.
The shared wrapper now honors an explicitly supplied behavior; every other
call site retains its prior default. This uses the installed React Native
keyboard component, consistent with its [behavior and offset contract](https://reactnative.dev/docs/keyboardavoidingview).
No submission, validation, backend, global keyboard-context or navigation
policy was changed. No dependency or SDK source was edited.

### Build Integrity And Local Controls

- [Final source manifest](verification/c05-event-insets-2026-10-12/candidate-v2.json):
  430 package files and 76 active source controls. Only the event page and
  keyboard wrapper differ from revision one; all 430 earlier candidate sources
  are preserved in the recorded local source archive. Existing APKs are retained.
- [Focused checks](verification/c05-event-insets-2026-10-12/tests-v2.json):
  29 event/keyboard contracts, 12 saved-exit transition controls and 83 mobile
  layout controls pass. Shared iOS/default Android behavior is explicitly checked.
  Another 24 isolated rendered cases pass across 320/390/412px, Sorani/English,
  light/dark and shown/hidden app navigation. Total: **148 scoped cases**.
- Candidate TypeScript and lint pass. The older standalone publication visual
  harness did not pass this run because its obsolete crypto/storage mocks do not
  model the current recovery code. That non-pass is retained, not represented as
  a product failure or a passing publication test. The new focused visual harness
  uses current isolated mocks and performs no submit or network write.
- Local build attempts 01/02 failed at Ninja's Windows path handling. A separately
  downloaded, digest-verified Ninja 1.13.2 was used without replacing SDK files or
  changing Windows security. Attempt 03 built, but its source map exposed cached
  build-16 code; attempt 04 still reused it because Expo suppresses cache reset
  under CI. Neither is final acceptance. The scoped local runner now removes the
  CI flag and forces only the JS bundle task to reset its cache. No cloud build
  or Sentry upload is enabled.
- Attempt 05 produced verified revision-one sources; its native keyboard failure
  led to revision two. [Attempt 06](verification/c05-event-insets-2026-10-12/build-06.json)
  builds the final revision successfully. Before signing and installation,
  [the source/bundle audit](verification/c05-event-insets-2026-10-12/bundle-audit-v2.json)
  matches 340 mapped source files and the exact bundle bytes inside the APK.
- [Signing](verification/c05-event-insets-2026-10-12/signing-v2.json) and
  [installation](verification/c05-event-insets-2026-10-12/installed-v2.json)
  retain package `com.kurdlove.app`, version code 17, the existing certificate,
  UID 10150, original installation time, 38 permissions and backup guards.
  This is a local x86_64 diagnostic revision, not a new store/OTA release.
  Final APK SHA-256:
  `1824dfff61bf4c01086cd6403e7b5e0962cf4a0ac5ab1d9bb307a2fa22edd4d8`.
  The temporary private signing file was ACL-restricted and removed.

### Installed Android Acceptance

[Final verification](verification/c05-event-insets-2026-10-12/final-verification.json)
binds these measurements to the final installed revision, fresh UI trees and
screenshots. Coordinates below are native pixels, not density-independent units.

| Case | Fully visible enabled button | Actual boundary |
| --- | --- | --- |
| Active input, hidden soft keyboard | y=2086..2212 | system navigation y=2274 |
| Date/time selected after focused input | y=1892..2018 | system navigation y=2274; all five app navigation items return |
| Visible numeric keyboard, scrolled to form end | y=1311..1437 | actual Android IME starts y=1499; scroll viewport ends y=1499 |
| Keyboard dismissed | y=1892..2018 | system navigation y=2274 |
| Gesture navigation | y=1955..2081 | native navigation inset starts y=2337 |

The button remains 126px high (48dp at this emulator density). Intermediate
scroll positions are retained as intermediate evidence, not accepted as fully
visible controls. The keyboard check requires the real visible IME frame and
full button height, not merely the app's unclipped accessibility rectangle.
Gesture navigation has no `navigationBarBackground` accessibility node, so its
boundary is taken from Android's visible navigation inset and cross-checked
against the same button geometry. Screenshots were also visually inspected.

The same native process survives these cases and its scoped log contains zero
fatal Android/React Native errors. No event is submitted; the fictional draft
is discarded through the normal confirmation. A helper input attempt before
the initial page had loaded failed safely without entering text; the fresh
ready-state observation and subsequent flow are the accepted evidence.

### Cleanup And Remaining Boundary

[Server readback](verification/c05-event-insets-2026-10-12/server-after.json)
matches the initial fixture, other profiles, all QA profile/consent/settings
digests, prior content and media. Only observation timestamps are excluded
from the historical readback comparison. No new content/media, exactly one
administrator, zero fixture/QA sessions and zero refresh tokens remain.
Server-confirmed logout is followed by an accepted cold welcome restart.

[Mode restoration](verification/c05-event-insets-2026-10-12/device-modes-restored.json)
confirms the original emulator keyboard/navigation settings.
[Shutdown](verification/c05-event-insets-2026-10-12/cleanup.json) confirms stopped
emulator/ADB, no test listeners and preserved app data. The older build-5 AVD
was not started; its 19 file metadata
records remain unchanged. Fourteen native screenshot receipts, including the
failed/intermediate observations, are hash-bound. Ninety-seven text evidence
files were checked for the fixture password, JWTs and private-key markers;
none were found. This is a bounded credential check, not a full security audit.

**Next:** return to the already named C05 operational remainder: authenticated
worker invalid-request acceptance with the existing administrator, then the
identified scoped job/heartbeat/alert test. The known valid-admin-session
prerequisite remains; do not repeat failed password attempts or weaken access.
Windows protection/private restore with measured 24/24 targets, separate
copy/keys/recovery ownership, other named language/operations remainders and
physical Android/iOS acceptance remain open. Do not repeat delivered native
publication/recovery/settings or this event safe-area proof as a new scan.

No backend/schema/policy, provider MFA, production, hosted admin, store, OTA,
paid/cloud build, commit or push was changed. The one locked plan and its local
admin snapshot are updated; M1 and release-candidate freeze remain open.

<a id="c05-admin-session-boundary-12-october-2026"></a>
## C05 Existing Admin Session Boundary, 12 October 2026

After the delivered Android event safe-area step, work returned to the existing
authenticated worker acceptance, not a new scan or expanded task.
[Read-only browser observation](verification/c05-worker-scope-2026-10-10/admin-session-boundary-2026-10-12.json)
records both available staging admin tabs displaying the ordinary login form.
Neither provides a usable signed-in admin page. This says nothing about sessions
on other devices and is not a new password-validity or database check.

No login was submitted, password retried, session extracted, reset sent, worker
called or remote state changed. The previous invalid stored-password finding
remains evidence, not permission to retry it. Provider logins and database access
are not substitutes for the required ordinary app-admin session.

The same next acceptance remains blocked: authenticated malformed worker input
must be rejected before any identified successful job/heartbeat/alert exercise.
Resume from normal sign-in with the one existing administrator. Do not create
another admin, weaken authentication, use a global queue sweep or present local
probe success as hosted acceptance. No new test tooling is needed merely because
this prerequisite is unavailable.

The delivered v5 worker installation, local probe compatibility and Android build
17 revision 2 evidence are preserved. No app, backend, Windows protection,
private restore, hosted admin, production, build, publication, commit or push
change was made. Only this evidence, the sole plan and its local admin snapshot
are updated. C05/H08 remain partially delivered and M1 remains open.

<a id="c05-network-guard-boundary-12-october-2026"></a>
## C05 Existing Network Check Boundary, 12 October 2026

With the authenticated worker acceptance still waiting for a normal admin session,
work advanced the already recorded local check boundary from the 11 October
native-release-runtime section. No completed product flow was reopened.

The active-app network check reproduced five diagnostics: two matches each for
Authorization/Bearer in the existing language and moderation clients, plus one
direct fetch in the subsequently delivered timeout-bound token verifier. These
were reviewed transport implementations, not five new security defects.
[Before/after results and exact source bindings](verification/c05-check-boundaries-2026-10-12/network-guard.json)
record the bounded correction and local regression results.

Only the checker and its new regression test were changed. TypeScript parsing
identifies one named top-level function in each of the three exact files; its
normalized SHA-256 must match the reviewed body. The two admin functions receive
only the Authorization exception, and the verifier receives only the fetch
exception. No whole-file exception or general SDK exception was added. Changed,
missing, duplicated or invalid bodies fail for explicit review; new calls or
credentials outside the bound functions still fail. Existing upload restrictions
and all other network rules are preserved. This is a focused static guard, not
proof against every possible JavaScript network alias or a full security audit.

Both the standard and active-app CLI paths pass and now execute the guard's 17
regression groups. The actual language client/gateway/SQL fixture passes 18
groups, moderation client 21 and token-timeout fixture 5: **61 distinct focused
groups**, not 78 from counting the guard twice. Those behavioral tests use local
synthetic data and substituted transports, not live administrator sessions or
hosted worker acceptance. The three product source files remain unedited.

The separate historical language-source boundary remains open. Its recorded
`Admin set {target.targetType} status to {status}.` template is no longer in
`supabase/functions/admin-moderate-content/index.ts`; related formatting exists
in `supabase/candidates/c03-moderation-transactions/operations.sql`. This is a
located candidate for reconciliation, not confirmed deployed SQL, a new source
mapping or approved translation coverage. Historical exports/entries were not
deleted, and no language snapshot was regenerated in this step.

**Next independent local remainder:** reconcile that already documented language
source boundary without rewriting historical evidence or hiding unresolved
entries. Authenticated worker invalid-body/job/heartbeat/alert acceptance still
requires the existing administrator's normal session. Windows protection and
actual private restore with measured 24/24 objectives, copy/key custody and
responsibility, other language review and physical Android/iOS remain open.

No account/login attempt, browser interaction, backend/data/security change,
hosted admin, production, native build, publication, commit or push occurred.
Delivered Android build 17 revision 2 and prior evidence remain delivered. The
sole locked plan and local admin snapshot are updated; M1 remains open.

## C05 language source boundary: 12 October 2026

Evidence: [bounded source reconciliation and export regression](verification/c05-language-source-boundary-2026-10-12/reconciliation.json).

Continued the named C05/H08 remainder from the previous network-control step,
without a new inventory scan or reopening delivered mobile work. The initial
source check reproduced two failures: a stale generated source snapshot and an
obsolete expectation that every historical dynamic registration still appears
in its original file. The first workbook run separately reproduced a stale
dictionary snapshot. These initial failures are retained in the evidence.

The historical `Admin set {target.targetType} status to {status}.` entry remains
unchanged in the export, including its ID, source hash, old file and key. The
old file is now a wrapper around the shared moderation handler. A separate
provenance result binds the exact normalized hashes of that wrapper, the shared
handler and the already identified local SQL candidate. It records the candidate
routine, reason field and parameter correspondence. It does not add a fabricated
AST occurrence, execute SQL or claim that the candidate is deployed or translated.
The source snapshot still truthfully reports **one dynamic entry not located in
its recorded file**. That one entry is explained, not deleted or counted as
current runtime coverage. Any change to the bound sources or historical record
fails for review; another missing entry is not covered by this exception.

The local catalog/export/source snapshots were regenerated through their existing
bounded generators. Three texts already translated in the mobile Sorani dictionary
are now included in the admin catalog: temporary city-service failure, location
failure and OpenStreetMap attribution. No existing dictionary row was changed or
removed. All **411 dynamic registrations and 4,738 historical contexts** are
identical, as are resources, glossary, field definitions and email source records.
The historical CSVs and runtime translation files were not rewritten. The
inventory remains 434 files; all those files and **450 protected non-generated
inputs in total** have unchanged byte hashes. No app or backend behavior changed.

Final checks: **47 source/provenance + 28 catalog + 21 context/presentation + 16
real XLSX export groups = 112 passing groups**. The workbook is generated and
parsed back by the existing tests; its hash is recorded. Regression cases cover
changed/missing/comment-only sources, wrong-file copies, CRLF/LF, altered or
removed historical records, extra missing registrations, reappearing sources,
stale wrapper evidence, bad counts and modified evidence hashes. This is local
source and workbook acceptance, not a hosted admin or physical-device test.

The refreshed snapshot has 4,379 dictionary rows, 4,974 static occurrences,
564 dynamic occurrences and 410 located dynamic entries. It still has 1,538
dictionary entries without recorded context or recovered source and 143 SQL
files outside this TS/JS/JSON parser. Existing separate historical SQL evidence
is preserved; these counts are not a promise of complete or human-reviewed
translation coverage. No runtime language package was rebuilt or activated.

**Next independent remainder:** the already documented C02 mobile language
observations (`to possibilities`, `Jan` and birthday accessibility labels),
with focused source/native follow-up rather than another full scan. Existing
administrator-authenticated worker invalid-body/job/heartbeat/alert acceptance,
protected-host/private restore with measured 24/24 objectives, custody and
responsibility, other named language acceptance and physical Android/iOS remain
open. The existing admin login boundary has not been retried or weakened.

No account/login attempt, browser interaction, backend/data/security change,
hosted admin, production, native build, publication, commit or push occurred.
Android build 17 revision 2 and prior delivered work remain delivered. Only local
control code, generated admin artifacts, evidence and the sole locked plan are
updated. M1 remains open.

## C05 profile locale: 12 October 2026

Evidence: [named Sorani observations, component screenshots and regression](verification/c05-profile-locale-2026-10-12/readback.json)
and [retained system-choice display check](verification/c05-profile-locale-2026-10-12/database-display/readback.json).

Followed the existing C05/H08 remainder from C02's build 10/11 observations,
without reopening delivered onboarding or starting another full scan. An isolated
before capture using the actual birthday/choice components reproduced `Jan`,
English birthday accessibility labels and partially translated
`Open to possibilities`. The broad old database-display assertion accepted any
changed label containing Sorani; it therefore did not catch this partial result.
The new named regression requires the exact full Sorani phrase and rejects Latin
fragments for this choice. It does not reject proper names across all content.

Added 19 exact Sorani dictionary entries: twelve Gregorian month labels matching
the already bundled CLDR data, three birthday-part accessibility labels, three
whole picker titles and the dating-intent phrase. The picker now passes a complete
title to translation instead of separately translated JSX children, exposes the
selected localized value to accessibility, and centers wrapped month labels.
No date calculation, age validation, stored ISO date or stored dating-choice value
changed. English values remain English. The dictionary addition takes precedence
over the generic `Open ...` command translator; that shared translator is unchanged.

After verification: **153 passing functional/source/Excel groups** (16 birthday,
15 auth presentation, 10 retained database display, 47 source/provenance,
28 catalog, 21 context and 16 XLSX), plus **16 component browser scenarios**.
TypeScript and lint of the two changed product files pass. The browser scenarios
use actual RN Web birthday/choice components, bundled fonts/dictionaries and
isolated providers at 320x568, 390x844, 412x915 and 844x390, English/Sorani and
light/dark themes. All twelve months select the expected unchanged ISO date;
the dating choice still stores `open`, disabled controls stay disabled, touch
targets remain at least 44px and checked text has no horizontal overflow.
Thirty-two after screenshots are hash-bound. Narrow dark, portrait light and
landscape month captures were visually inspected; long month names wrap cleanly.
The initial before harness needed its inactive language-pack provider explicitly
mocked; that harness error was not a product defect. Before-mode success means
observation capture only, not acceptance of the untranslated display.

Admin catalog/export/source artifacts were regenerated with the existing tools,
not a new inventory. There are now **4,398 dictionary rows**, all 4,379 previous
rows unchanged, 19 additions and no deletions. All 4,738 prior historical contexts
are preserved; 13 existing recorded contexts now link to the added translations,
giving 4,751 links. All 411 dynamic registrations, resources, glossary, field
definitions and email records are preserved. The inventory remains 434 files;
of the prior 450 protected inputs, only BirthdaySelector and soraniManual changed.
The historical missing dynamic registration remains separately explained, not
counted as a current source occurrence. Unlocated source entries and separate SQL
evidence are not converted into full translation coverage. The generated XLSX was
parsed back successfully and its hash is recorded. No remote language package was
built, activated or published; the admin artifacts are local only.

**Next:** compile/install these two product changes and check the same named
labels in the Android test app using the existing environment. Build 17 revision
2 remains delivered, but does not contain this local fix. The browser results are
not native layout, TalkBack/VoiceOver, physical Android/iOS or human Sorani
acceptance. Do not repeat previously delivered full onboarding or other flows.
Existing admin-authenticated worker acceptance, protected-host/private restore
with measured 24/24 objectives, custody/responsibility and other named language
and physical-device remainders stay open.

No account/login, live database, backend/security, hosted admin, production,
native build/install, remote language activation, publication, commit or push
occurred. The sole locked plan and local admin snapshot are updated; M1 remains
open. Earlier delivered work and evidence are preserved.

## C05 profile locale native: 12 October 2026

Evidence: [installed Android Sorani readback](verification/c05-profile-locale-native-2026-10-12/readback.json),
[candidate and source bindings](verification/c05-profile-locale-native-2026-10-12/candidate.json),
[compiled bundle audit](verification/c05-profile-locale-native-2026-10-12/bundle-audit.json),
[signed package](verification/c05-profile-locale-native-2026-10-12/signing.json),
[data-preserving installation](verification/c05-profile-locale-native-2026-10-12/installed.json),
[independent final staging read](verification/c05-profile-locale-native-2026-10-12/server-after.json)
and [environment cleanup](verification/c05-profile-locale-native-2026-10-12/cleanup.json).

Completed the specific native remainder from the preceding entry, not a new full
scan. Android diagnostic **build 18** was compiled locally with existing tools,
signed with the existing application identity and installed over build 17 revision
2 without uninstalling or wiping data. UID and first-install time are unchanged.
The APK SHA-256 is
`511ced9011be80017edb79b6ce34d7f070c7f579812d4256d7c51dfa50e4ab84`.
It is an x86_64 emulator build, not an ARM physical-phone distribution or a frozen
release candidate. No cloud build, paid build or source-map upload was started.
The temporary ACL-protected private signing file was removed. The same certificate,
38 permissions, non-debuggable state, backup guards and 16 KB ZIP alignment pass.

The isolated candidate changes only BirthdaySelector, soraniManual and its own
version code; 427 of 430 files match build 17 revision 2. All 430 candidate files,
77 active-source controls and 340 mapped code/JSON sources are checked. Both fixes
are present in the packaged Hermes bundle, whose bytes match the build output.
Type checking, lint and Android prebuild pass. No further active product-source
changes were made in this step; the preceding local regression evidence remains
valid. Binary font placeholders in a source map are not treated as source-byte
equality evidence; the auditor explicitly checks code/JSON sources.

Native Android 16 / API 36 checks used the existing C05Settings36 installation at
1080x2400, density 420, with font scales 1.0 and 1.3. The ordinary registration UI
was exercised with an unsubmitted fictional local draft, never a new account:

- All three birthday controls expose Sorani accessibility labels and localized
  selected values. Day, month and year picker titles are complete Sorani phrases.
- All twelve month buttons have the expected bundled CLDR names in both their
  visible text and Android accessibility tree. January and November selections
  display the translated value; no English month abbreviation remains there.
- At enlarged font size, long month names wrap inside their buttons. The final
  month row becomes fully visible after normal scrolling, and December can be
  selected. The selected November field also wraps without clipping its text.
- The existing hidden ordinary staging fixture was logged in through the normal
  login form. Its saved dating value `open` remains checked and displays the exact
  full Sorani phrase, with no leftover `to possibilities`. The profile was not
  saved or otherwise changed.

Thirteen readback groups pass, with **13 UI-tree-accepted native screenshots** and
one separate environment-incident screenshot. Before the flow, Android System UI
displayed a not-responding dialog after compilation/launch; choosing Wait restored
the environment. This incident is retained, not silently counted as a passing app
screen. Scoped app-process logs before logout and after a full restart show zero
fatal entries. The extra Back action and one incorrect assumed sign-out selector
were test-navigation mistakes; fresh UI observations corrected them, and no failed
screen assertion was recorded as a passing screenshot.

Normal logout succeeded. Independent pinned, read-only staging snapshots differ
from the before snapshot only in observation timestamps: fixture profile,
consents/settings, prior QA profiles, all recorded content/media and the single
administrator remain unchanged. The fixture's sessions/refresh credentials went
0 -> 1 -> 0, with all QA sessions/refresh credentials at zero afterwards. No new
content, media, account or consent record was created. Registration policy boxes
are unchecked again after login/logout cleanup. The app is signed out after a
cold restart; the language and font size are restored to English and 1.0.
Emulator and ADB are stopped, installed build 18 and device data preserved, and
the old build-5 AVD was never started; its 19-file metadata inventory is unchanged.

**Delivered:** the named birthday/month/dating translation fixes are now checked
in an installed Android build, not just source or RN Web. Do not repeat this
delivered portion. The existing untranslated image/accessibility labels observed
on welcome/auth remain a separate C02 remainder; this is not whole-app Sorani or
TalkBack/VoiceOver approval. Next independent local language work is that already
documented accessibility-label remainder, without redesign or another full scan.
Admin-authenticated worker/job/heartbeat/alert acceptance still needs a valid
normal admin session; no known-invalid password retry or session extraction was
attempted. Protected-host/isolated restore with measured 24/24 objectives,
copy/key custody and responsibility, other named provider/language work, human
Sorani review and physical Android/iOS remain open.

No backend/schema/policy/security/provider-account change, production or hosted
admin deployment, language-package activation, store publication, OTA, commit or
push occurred. Only local diagnostic packaging/testing, evidence and the single
plan/admin snapshot were updated. Earlier delivered work is preserved; M1 remains
open.

## C05 welcome auth locale: 12 October 2026

Task: **C05/H08 + C02**, limited to the already recorded English image and
accessibility labels on welcome/auth. The installed build-18 birthday/month/dating
acceptance above is preserved, not reopened. Evidence:
[scoped readback](verification/c05-welcome-auth-locale-2026-10-12/readback.json),
[before reproduction](verification/c05-welcome-auth-locale-2026-10-12/before.json).

The focused test reproduced 13 failing Sorani groups out of 23; the ten English
groups already passed. Raw `expo-image` labels bypassed the existing translator.
Welcome card labels translated the sentence but retained the English category;
the Events example also matched an earlier broad dynamic rule. Only five welcome
expressions and one auth expression were changed: obtain the existing translator,
translate each image label, and translate the category before composing its label.
The existing dictionaries and dynamic translator are unchanged. No layout,
navigation, authentication, consent, persistence or backend behavior was changed.
Unknown custom names remain intact and admin-pack category translations reach the
labels. Language switching does not cache the previous language.

**191 focused test groups pass:** 23 label, 12 welcome presentation, 15 auth
presentation, 50 source reconciliation, 21 context, 16 Excel export, 28 catalog
and 26 review groups. App TypeScript and lint pass. The new regression check is
included in the existing `i18n:check` command. The broader command was started but
stopped during its existing full in-memory source-inventory test, outside this
targeted verification; the full command is explicitly **not** reported as passing.
No new source inventory or backlog was adopted from that run.

The actual compiled web app passes **eight mobile-browser flows**: WebKit at
390x844 and Chromium at 360x800, English/Sorani and light/dark themes. Each checks
the hero, four feature cards and their detail images, all five auth scenes, and
in-place switching to the other language and back. Account creation is never
submitted and credentials are never entered. Primary actions remain 48 points,
no horizontal overflow appears, and feature open/close/start navigation passes.
Thirty-two screenshots are hash-bound in the readback. These are browser results,
not installed native, VoiceOver, TalkBack or physical-device acceptance.

All external requests were intercepted, all non-GET requests rejected and no real
network writes occurred. Early test-only attempts are retained as unaccepted:
an omitted synthetic auth-provider setting failed closed; Metro then retained
the old inlined setting until a clean export; the first image probe incorrectly
looked for aria-label rather than the image's accessible alt name. The corrected
probe checks the real image role/name. No app security change worked around these
test setup errors.

Admin/Excel retains all **4,398 runtime rows, 4,751 historical contexts and 411
dynamic records**, byte-identical to the pre-change catalog/export. Three exact,
reviewed current-expression mappings preserve the original welcome record IDs;
arbitrary expression changes, wrong files, comments and tagged lookalikes still
fail matching. All occurrence/context IDs remain intact; only the two inventoried
app files changed. The separate retired SQL-wrapper observation stays unchanged
and is not promoted to active-source or deployed evidence. Admin artifacts remain
local, with no language-package activation or hosted admin deployment.

The 77 prior controlled active sources and signed build-18 APK are unchanged.
The two pre-edit screen files match that candidate's inventory. **Delivered now:
the scoped source fix, compiled web checks and preserved admin/Excel provenance.**
**Next: compile/install and verify these exact welcome/auth labels on Android,
preserving the existing device data and signing identity.** Build 18 does not
contain this new fix. Do not repeat the delivered birthday/event/recovery flows
or start another full scan. Physical Android/iOS, actual screen-reader and human
Sorani review remain open, alongside the named admin-session/worker, protected
host/restore, 24/24 measurements, copy/key custody and provider remainders.

No new APK, cloud build, backend/schema/policy, account/security/provider setting,
production/hosted admin deployment, store/OTA, commit or push was performed.
The single locked plan and local admin snapshot are updated; M1 stays open.

<a id="c05-welcome-auth-native-12-october-2026"></a>
## C05/H08 + C02: Installed Android Welcome/Auth Labels, 12 October 2026

**The named welcome/auth accessibility-label correction is now delivered in
installed Android diagnostic build 19.** This is the bounded native follow-up to
the preceding local/web result, not another full scan or acceptance of every
language surface. [Consolidated readback](verification/c05-welcome-auth-native-2026-10-12/readback.json)
passes all **12 groups** and binds **30 accepted UI-tree screenshots**, plus one
separate environment-incident screenshot that is not application acceptance.

The local [candidate](verification/c05-welcome-auth-native-2026-10-12/candidate.json)
contains 430 inventoried files and 79 active source controls. Only welcome.tsx,
auth.tsx and the diagnostic version number differ from build 18: 427 candidate
files and all 77 previous source controls remain byte-identical. The preceding
191 focused local groups, eight mobile web flows and preserved admin/Excel
catalog evidence remain delivered; no repeated full i18n-suite pass is claimed.
Candidate typecheck, focused lint and Android prebuild pass.

[Local compilation](verification/c05-welcome-auth-native-2026-10-12/build-01.json)
completed successfully without a cloud build or source-map upload.
[Bundle verification](verification/c05-welcome-auth-native-2026-10-12/bundle-audit.json)
matches 340 mapped code/JSON sources and the compiled bundle inside the final APK.
[Signing](verification/c05-welcome-auth-native-2026-10-12/signing.json) uses the
existing identity; 38 permissions, backup exclusion, non-debuggable state and
16 KB ZIP alignment remain unchanged. The protected temporary signing file was
removed. APK SHA-256:
`d053796f596ec5da4726d26b5c5c55f174101a992c88c2d090014aeddc71c390`.
[Installation](verification/c05-welcome-auth-native-2026-10-12/installed.json)
preserves the original UID, first-install timestamp and app data in the existing
C05Settings36 Android 16 emulator. No uninstall, wipe or signing-key rotation.

Native acceptance covers both Sorani and English, switching through the actual
welcome control: the hero image; all four category action labels; all four card
images; all four detail images; and all five registration/login scene images.
Android exposes the translated image labels as separate native image nodes.
Representative evidence:
[Sorani hero](verification/c05-welcome-auth-native-2026-10-12/welcome-hero-ckb.png),
[event details](verification/c05-welcome-auth-native-2026-10-12/welcome-detail-events-ckb.png),
[secure registration scene](verification/c05-welcome-auth-native-2026-10-12/auth-secure-ckb.png),
[English login](verification/c05-welcome-auth-native-2026-10-12/auth-login-en.png).
Registration stopped before email/password entry or submission. No new account
was created. The existing hidden ordinary fixture was used once through normal
login/logout to retire the local synthetic registration draft; the two consent
checkboxes are again false in
[post-logout registration](verification/c05-welcome-auth-native-2026-10-12/registration-after-logout.json).

Independent [before](verification/c05-welcome-auth-native-2026-10-12/server-before.json)
and [after](verification/c05-welcome-auth-native-2026-10-12/server-after.json)
database readbacks match apart from observation timestamps. Existing profiles,
fixture visibility/consents, QA records, posts/stories/events and private media
remain unchanged; one existing administrator remains. The ordinary test login
temporarily had one session/refresh token, then both return to zero. No content,
profile, account, backend, policy or provider-security change.

The [signed-out cold restart](verification/c05-welcome-auth-native-2026-10-12/signed-out-after-restart.json)
returns to English welcome with the expected image label and a different app
process. App-PID fatal-log counts are zero before/after restart.
[Cleanup](verification/c05-welcome-auth-native-2026-10-12/cleanup.json) confirms no
test listeners, emulator and ADB stopped, build 19/data retained, and the older
build-5 device's 19-file metadata unchanged. No claim of a full old-device disk
hash comparison is made.

Test-environment qualifications are retained, not counted as product successes:
Android System UI briefly reported not responding after startup; choosing Wait
restored it. The screenshot guard initially rejected the empty password hint;
only the two exact English/Sorani placeholders were allowed, with real credential
capture still blocked/redacted. A shutdown guard stopped during transient ADB
device removal; cleanup resumed only after a fresh empty device list and absent
emulator ports. Windows PowerShell's metadata BOM was handled by the JSON reader,
without rewriting the original evidence.

**Do not repeat these delivered labels, birthday/month/dating, event or recovery
tests as open work.** The existing next operational remainder is normal admin
login followed by the already named invalid-worker/job/heartbeat/alert checks;
no known-invalid password retry, session extraction or weakened protection.
Protected-host/isolated restore with measured 24/24 targets, separate copy/key
custody/responsibility, named language/provider configuration, human Sorani
proofreading and physical Android/iOS with TalkBack/VoiceOver remain open.
This x86_64 emulator diagnostic is not a frozen release candidate, physical
device approval, whole-app language acceptance or iOS result. No new product
code in this step, production/hosted admin change, language activation, store/OTA,
paid/cloud build, commit or push. The same locked plan and local admin snapshot
are updated; M1 remains open.

<a id="c05-remaining-access-boundaries-12-october-2026"></a>
## C05/C02 Remaining Access Boundaries, 12 October 2026

The next continuation checked existing prerequisites only. It did not repeat the
delivered Android build-19 label acceptance or start another app scan.
[Boundary receipt](verification/c05-worker-scope-2026-10-10/remaining-access-boundaries-2026-10-12.json)
records the following results, none of which is a completed operational test:

- Both available hosted-admin tabs show the ordinary sign-in form. No login,
  known-invalid password retry, session extraction or worker request was made.
  Normal existing-admin sign-in still precedes authenticated malformed-input
  rejection and the bounded job/heartbeat/alert acceptance.
- The current process is not elevated. The retained host-protection receipt is
  still the 10 October query error, not a fresh successful protection result.
  This does not establish that disk encryption is disabled. No repeat UAC prompt,
  security change, private backup/key read or restore was attempted. The existing
  read-only helper and receipt remain byte-preserved.
- The independent, already planned genuine Excel-client remainder was attempted
  against the retained offline test copy. Excel started, but its observed Open
  control failed with `coordinate input geometry is unavailable`. Fresh window
  selection followed by screenshot capture failed with `SetIsBorderRequired`
  unsupported-interface error `0x80004002`. No workbook grid, add-in setup, cell
  edit, save or import was reached. This reproduces the known tool limitation,
  not an application defect. No alternate UI driver was substituted.

Only the exact empty Excel instance started for this attempt was stopped, after
checking executable path, title, window handle and start time. No Excel process
remained. The original workbook and retained test copy have the same before/after
SHA-256. App, backend, accounts, security settings, installed emulator data and
all delivered acceptance remain unchanged. No build, deploy, language activation,
publication, commit or push took place.

**Resume these branches only when their respective prerequisite changes:** a
normal admin session, a genuine fresh elevated host-protection result, or working
Excel control. An unchanged `next` request is not evidence of those changes and
must not start another password/UAC/tool retry loop. Other named provider/owner,
Sorani proofreading, screen-reader and physical Android/iOS remainders stay open.
M1 is not complete. Only the existing plan/evidence and local admin snapshot are
updated; locked scope and completed work are preserved.

<a id="c05-admin-recovery-request-12-october-2026"></a>
## C05 Existing Admin Recovery Request, 12 October 2026

Following the owner's continuation, the ordinary staging login's `Forgot
password?` button was inspected as a possible recovery route for the same
existing administrator. One click submitted the request directly rather than
opening the intermediate form that had been expected. The visible UI then
reported that a password-reset email was sent to `kurdish.designer@gmail.com`
and that its secure link opens Admin password recovery. This discrepancy was
disclosed to the owner immediately. No second request was sent.

[Recovery receipt](verification/c05-worker-scope-2026-10-10/admin-recovery-request-2026-10-12.json)
records the UI observation only. Mailbox delivery, link validity and successful
recovery have **not** been verified. No password was entered or changed, no
authenticated session was established, and no worker request or security-setting
change was performed. The owner must complete any new-password entry,
confirmation and submission in the ordinary recovery flow; no credential is
requested in chat.

The current prerequisite is completion of that recovery if needed, followed by
normal sign-in as the existing administrator. C05 malformed-worker rejection,
bounded job/heartbeat/alert acceptance and C03's named authenticated browser
remainder remain open. An unchanged `next` must not resend recovery email, retry
the rejected saved credential or repeat delivered app tests. No new admin,
authentication bypass, provider-MFA change, publication, commit or push occurred.
The locked scope and prior acceptance are preserved; M1 remains open. Only this
evidence, the sole plan and the local generated admin snapshot are updated.

<a id="c05-owner-password-changed-12-october-2026"></a>
## C05 Owner-Reported Password Change, 12 October 2026

The owner reports completing the password change through the emailed link on
their mobile device. This supersedes the pending owner-recovery step above;
it is an owner report, not an independently observed PC sign-in or worker test.
The new password was not requested, received or entered by the agent. The owner
was directed to enter it only in the ordinary staging-admin login form, not in
chat. No further recovery message or retry of the rejected old credential was
made. No account, provider MFA or security setting was changed by this work.

The remaining C05/C03 prerequisite is a normal authenticated session for the
existing administrator in the PC browser. Mobile password recovery does not
establish that session. The named worker/job/heartbeat/alert and authenticated
admin remainders remain open; previous delivered mobile and staging evidence
stays valid. While that prerequisite is outstanding, only the already scoped
C01 account-change guidance was completed locally; see the existing
[C01 report](kurdlove-preferences-discovery-admin-audit-2026-09-11.md#c01-account-handover-guidance-12-october-2026).

<a id="c05-browser-fill-rejected-12-october-2026"></a>
## C05 Browser-Filled Sign-In Rejected, 12 October 2026

The existing staging-admin tab still showed the ordinary login form. AX and
DOM field observations did not show populated values, while a screenshot showed
the known administrator email and a masked password with browser-fill styling.
The agent did not reveal, read or copy the password. One ordinary Sign In click
changed the button to Signing in, then the UI returned Invalid login credentials.
No authenticated session or worker acceptance was established.

The visual presence of a masked password did not prove that the saved credential
had been updated after the owner's mobile password change. This attempt must not
be counted as a resolved prerequisite or a new product defect. Earlier warnings
against retrying rejected credentials remain valid; do not repeat this browser
fill on another unchanged Next. No new password was entered, recovery email sent,
account created, MFA changed, auth bypass used, or worker request submitted.

The existing login tab was marked for handoff, and showing it in the Codex panel
was requested; the app returned queued, not confirmed visible. The owner needs
to enter the new password directly into the ordinary PC-admin login form and
complete sign-in. No password is requested in chat. Only after that session is
verified should the named C05 malformed-worker and bounded job/heartbeat/alert
tests, C03 authenticated remainder and C01 guide-opening check resume.

Domain purchase remains explicitly deferred. No completed implementation or
acceptance was reopened and no new scan was started. Existing plan/report and
local generated snapshot are updated only; locked scope, task IDs and earlier
delivered evidence are preserved. M1 remains open. No deploy, commit or push.


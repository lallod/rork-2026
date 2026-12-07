# Monitoring and alerting runbook

Procedure reference only. Work order, approval boundaries and status are governed by
[PLAN.md](../PLAN.md#admin), tasks C05/H08. This is not a separate execution plan.

Status verified 2026-07-30:

- Expo/React Native and Next.js Sentry SDKs are installed.
- The mobile app has a root crash boundary with a retry screen.
- The admin has client, server, edge, request-error, and global-render error capture.
- Monitoring stays disabled when no valid DSN is configured.
- Default personal information, screenshots, view hierarchy, breadcrumb content, request headers, request bodies, URL queries, extras, email patterns, and bearer tokens are not sent.
- App and admin production builds pass with monitoring disabled.

## Managed configuration

Create separate Sentry projects for the mobile app and web admin. Configure these only in EAS/hosting managed environments:

```env
EXPO_PUBLIC_APP_ENV=production
EXPO_PUBLIC_APP_RELEASE=kurdlove@1.0.0
EXPO_PUBLIC_SENTRY_DSN=[mobile-public-dsn]
EXPO_PUBLIC_SENTRY_TRACES_SAMPLE_RATE=0.05

NEXT_PUBLIC_APP_ENV=production
NEXT_PUBLIC_SENTRY_DSN=[admin-public-dsn]
NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE=0.02
SENTRY_DSN=[admin-server-dsn]
SENTRY_ORG=[organization-slug]
SENTRY_PROJECT=[project-slug]
SENTRY_AUTH_TOKEN=[private-build-token]
```

The DSNs are client configuration. `SENTRY_AUTH_TOKEN` is private and build-only. Never store it in Git or expose it through an `EXPO_PUBLIC_` or `NEXT_PUBLIC_` variable.

The 10 October approved test-only credential is in Windows Credential Manager,
service `kurdlove-sentry`, account `c05-staging-build-20261010`. It contains the
`org:ci` build token and the two public EU DSNs. Read it only in the local build
process; never print the record, pass the private token in command arguments, or
copy it into a client bundle or plaintext environment file. This does not
authorize production activation or a new provider permission.

Both project settings also require IP storage prevention and the additional
sensitive fields `city`, `subdivision`, `region`, `country_code`, `ip_address`.
IP storage prevention alone does not suppress provider-derived geographic
context. [Sentry's documented filter](https://www.sentry.help/en/articles/13964201-can-i-disable-ip-geolocation-for-gdpr-compliance)
can take 5-15 minutes to propagate and applies to new events, not old records.
Check the actual processed event; do not infer privacy acceptance from saved
settings or `sendDefaultPii: false` alone.

## Activation test

1. Enable DSNs in preview, not public production.
2. Build signed iOS and Android previews plus the admin production build.
3. Trigger one controlled crash from a temporary QA-only build flag.
4. Confirm symbolicated mobile and admin events arrive in their correct projects.
5. Confirm events contain no email, biography, message, post, photo URL query, authorization header, access token, or uploaded screenshot.
6. Remove the QA crash flag before the release commit.

An isolated browser fixture using the unchanged admin instrumentation can prove
ingestion, source-map resolution, filtering and receipt of an alert. It does not
replace the signed native previews or the deployed admin build above. The
[10 October bounded acceptance](kurdlove-worker-staging-deploy-2026-09-30.md#c05-sentry-build-acceptance-10-october-2026)
records that exact boundary; keep its completed receipt instead of repeating it
as an unstarted provider setup task.

The [later actual-build check](kurdlove-worker-staging-deploy-2026-09-30.md#c05-sentry-next-native-build-10-october-2026)
also proves the real Next.js production-mode build and unchanged instrumentation
on loopback, with a temporary test route only in an isolated copy. Source maps
resolve to that route's real source line. It is still not hosted HTTPS acceptance.

The subsequent [hosted admin acceptance](kurdlove-worker-staging-deploy-2026-09-30.md#c05-sentry-hosted-admin-10-october-2026)
closes that admin-only gap with KURDLOVE-ADMIN-3, private source maps and actual
processed source frames from the HTTPS staging build. Signed native acceptance
is still separate. The active staging artifact has the test route removed;
three package-only `_redirects` rules retire the old HTML/data path and exact
test chunk to `/admin/`. Removing files alone left a stale cached QA page on
the canonical host, despite a 404 from the new pinned deployment. No cache
purge is claimed. Preserve those rules in later staging packages until the
old cached paths are independently verified expired, and never redeploy the
QA artifact. Verify actual canonical responses after deployment, not only
the dashboard's success notice or the pinned version. Exact rules, artifact
hashes and five successful retirement checks are in the linked evidence.

This test build uses `staging-c05-hosted`, zero trace sampling and the approved
EU admin DSN. It does not configure production or a server runtime. The existing
private build token remains only in the protected local credential store and
build process. The previously owner-confirmed alert email remains delivered;
do not require a new receipt merely to re-prove the same email channel.

For Expo/Hermes, keep `getSentryExpoConfig` inside the existing Rork Metro wrapper,
with `includeWebReplay: false` and `enableSourceContextInDevelopment: false`.
The existing transformer and image parser guards must stay loaded first.
[Sentry's Metro integration](https://docs.sentry.io/platforms/react-native/manual-setup/metro/)
binds the bundle and source map via Debug IDs: checking only for an ID in the map
is insufficient. The 10 October iOS and Android Hermes exports now contain their
maps' respective IDs. This is build evidence, not native runtime symbolication.
No mobile source map was uploaded or signed preview produced in that check.
Use the existing approved build-only credential for the bounded preview upload;
never pass it to Metro or a public environment variable. Do not enable production
monitoring, web replay or source-context middleware to make this test pass.

## Native Update And Rollback Boundary

The [10 October compiled capability check](kurdlove-worker-staging-deploy-2026-09-30.md#c05-native-recovery-capability-10-october-2026)
shows that the existing Android monitoring APK has its updater disabled, no update
URL/runtime/channel, and no wired minimum-version consumer. Its successful fatal
crash restart is not a version rollback. Admin `app_version` is metadata, not a
remote client-version gate. Do not change that field to claim old clients blocked.

For this APK, recovery requires an approved replacement signed native build.
Bind its source, package/signing identity, build number, backend compatibility and
storage compatibility before installation. Exercise it on an isolated test device
with disposable data; preserve unsent drafts and verify that account boundaries
and private stores remain intact. Do not uninstall, clear data, force a downgrade
or weaken platform protections to manufacture a passing recovery result.

OTA is a separate path: [Expo's setup](https://docs.expo.dev/eas-update/getting-started/)
requires native configuration, and [rollback](https://docs.expo.dev/eas-update/rollbacks/)
instructs compatible clients to use a previous or embedded update. A remote publish
alone is not proof of receipt. Do not enable it or change channels as part of a
read-only check, and never disable anti-bricking measures to force compatibility.
No live rollback, minimum-version enforcement or iOS acceptance is claimed yet.

The [11 October startup adapter](kurdlove-worker-staging-deploy-2026-09-30.md#c05-native-release-runtime-11-october-2026)
now connects the tested evaluator to startup/foreground checks and a localized
notice. Active-source `NATIVE_RELEASE_CONFIGURATION` remains null. The original
build 3 lacks this adapter; the isolated build 4 below contains it. The separate preview policy described
below is disabled; no app requirement is active. Before activation, independently verify the exact HTTPS policy and update
destinations, compiled package/version/build, EAS project and backend binding.
Do not infer these from admin metadata or a policy's own destination.

The adapter uses a public, credential-free, non-redirecting streamed JSON request,
bounded to 16 KiB decoded bytes and a five-second lifecycle deadline. The source
is an exact build-configured HTTPS URL with ordinary TLS verification, not
certificate pinning or a signed-policy protocol. Hosted source/client acceptance
and compiled disabled-policy transport/storage are delivered below. The later
native notice exercise below covers advisory/required behavior and the actual
destination handler, with an explicit unauthenticated settings non-pass.
Cached public policy supplies only the scope-bound revision
high-water mark; it is never used to enforce a requirement while offline. Older
revisions or changed contents at the same revision are refused. Retire a live
requirement with a valid higher disabled revision, not by deleting local storage.

The [11 October hosted-source test](kurdlove-worker-staging-deploy-2026-09-30.md#c05-native-policy-hosted-11-october-2026)
uses only the `c05-native-release` **Preview** branch in `kurdlove-admin-staging`.
The pinned test URL is
`https://c05-native-release.kurdlove-admin-staging.pages.dev/native-policy.json`.
Do not deploy this five-file fixture to main: that would replace the admin site.
The accepted main deployment remains `9de6f04d-9691-4fe8-a362-1dd49ada72ca`.
The fixture has no app download and is not a production release service.

The disabled revision is intentionally valid for only 23 hours. For a later
native exercise, publish a reviewed higher revision with fresh timestamps to the
same preview, then verify exact HTTPS bytes, MIME, no-store, scope and fail-open
behavior again. Preserve previous receipts. Do not create an automatic refresh
job or lengthen the evaluator's 24-hour bound to conceal expiration. Keep the
active application's configuration null until its separate native-candidate step.
Bind any update destination independently to the actual newer signed build; the
existing Expo build 3 dashboard is baseline evidence, not a newer update target.

The [11 October native-upgrade test](kurdlove-worker-staging-deploy-2026-09-30.md#c05-native-upgrade-11-october-2026)
adds a separately verified signed build 4 and a real 3-to-4 installation on the
dedicated Android 16 emulator, without clearing data. Its package/signer match
the baseline; original first-install time, app UID and guest Sorani preference
are preserved. The compiled adapter receives the disabled HTTPS policy and
persists its revision in AsyncStorage. Synthetic plain/protected test markers
created in build 4 survive its cold restart. They do not establish secure-store
migration from build 3 or authenticated-session/draft/media recovery.

That original build 4 is an isolated diagnostic candidate, not a frozen release
candidate. OTA remains disabled and its update-destination list is empty. Its
receipt alone establishes no rollback, required notice or native update-link
acceptance. The later notice variant and replacement below add bounded evidence;
retain all original APKs, receipts and emulator data.

The [11 October native notice and recovery exercise](kurdlove-worker-staging-deploy-2026-09-30.md#c05-native-notice-and-recovery-11-october-2026)
uses a candidate-only synthetic guest route and the unchanged real notice code.
Sorani advisory dismissal, required-mode Android Back handling and the Update
button opening the exact independently verified Expo build-5 destination pass.
The default Android WebView handler reached Succeeded/Install; browser Install
and store/automatic delivery were not exercised. The settings exit hit the app
error boundary because this guest fixture lacks AppDataProvider. Keep this as
not accepted; it is not authenticated settings acceptance or proof of a broken
authenticated flow. Cold welcome and the real auth route remained reachable.

The requirement was retired with higher disabled revision `1791680707923`,
received by the native adapter and expiring `2026-10-12T00:05:07.923Z`. No automatic
refresh is configured. Preview remains separate and main/admin is unchanged.
Signed build 5 then replaced build 4 without clearing data or forcing a downgrade.
Package/signer/UID/first-install time, Sorani and both build-4 synthetic storage
markers survive installation and cold restart. Its read-only probe cannot
recreate markers. It restores the exact active null policy configuration and
contains no synthetic public route. Emulator/ADB are stopped with data retained.
This proves bounded forward replacement, not real sessions/drafts/media,
version rollback, iOS or physical-device acceptance. No live app requirement
is enabled and no production/store release follows from these test receipts.

The [later account-exit correction](kurdlove-worker-staging-deploy-2026-09-30.md#c05-account-exit-guard-11-october-2026)
changes only the active notice's destination selection: unverified/guest access
goes to auth, outstanding consent goes to policy review, and verified consented
accounts go to settings. The original root/auth/data-provider guards are unchanged.
Nine isolated component route cases and the existing 32 visual cases pass after
the reproduced unconditional-route failure. This is a local correction only;
previous APKs do not contain it. Keep the recorded native settings non-pass open
until the changed action is retested in a compiled candidate. Authenticated
settings, sessions, drafts and media still require their own real acceptance.

Missing, malformed, expired or wrong-environment responses fail open. Background,
timeout and scope change clear the notice; expiry removes it and checks again.
The notice is a sibling of navigation, not a replacement for mounted screens.
Account recovery, legal consent, account management and safety routes stay
available, and a failed update-link handler provides a continue action. This is
an availability-oriented UX control, never server authorization or a security
fix for unsupported clients. Preserve sessions and drafts; the native notice,
link and forward replacement receipts above do not replace authenticated
account-management or full persisted-data compatibility acceptance. The synthetic
settings non-pass stays explicit; local UI tests alone cannot close that gap.

The [compiled guest-account retest](kurdlove-worker-staging-deploy-2026-09-30.md#c05-native-account-exit-retest-11-october-2026)
now supersedes that specific guest-error remainder. Diagnostic build
`b915485f-0792-4254-9795-720de14d9f93` contains the corrected actual notice;
English and Sorani account actions reach the existing auth entry, then the real
sign-in form without submitting credentials or accepting policies. This closes
the guest-provider failure, not authenticated settings/session/draft/media or
physical/iOS acceptance. Do not repeat it merely to continue another task.

Only a separate `C05Settings36` emulator was installed; the prior build-5 AVD
stayed stopped and unchanged by file metadata. Both are retained, with emulator
and ADB stopped. Final Preview revision `1791683713862` is disabled, has null
version/destination values and expires `2026-10-12T00:55:13.862Z`; it was received
and persisted by the compiled app. No auto-refresh or real user requirement is
enabled. Main/admin and active null-policy configuration remain unchanged.
The first no-notice capture preceded cache refresh and is not the final receipt;
use `disabled-received.json` from this retest for the retirement proof. Keep the
old build-5 recovery evidence separately: it does not contain the route fix.

For an incident, retain build/environment, affected function, sanitized event ID,
last known compatible artifact, decision owner and next communication time. Share
only those facts through the agreed incident channel; do not include private
messages, photos, session tokens, signing keys or backup contents. Responsibility
and the real recovery exercise remain in C05/H08, not a new task queue.

## Required alerts

- New fatal mobile crash.
- Crash-free users below 99.5% in a release.
- Admin error rate above the agreed baseline for five minutes.
- Repeated authentication, payment webhook, push queue, upload, or account-deletion worker failures.
- Account-deletion request reaching five failed attempts.

Start with low sampling. Increase performance sampling only after measuring event volume and verifying privacy.

## C05 Exercise Boundaries

Use the current remainder in PLAN.md; this procedure does not authorize activation.
The [10 October provider check](kurdlove-worker-staging-deploy-2026-09-30.md#c05-provider-prerequisites-10-october-2026)
records the actual Free-plan backup limit and Sentry sign-in boundary.

For a worker exercise, identify the exact disposable environment, account/media
and expected queue request before any destructive call. Both deployed workers
process shared queues; a previously empty queue and `limit: 1` are not a fixture
allowlist. Do not run `supabase-activate-account-deletion-worker.cjs --apply` for
a no-schedule test: it also sets secrets, deploys, deletes a fixture and schedules
recurring processing. Keep those operations separate from acceptance testing.
The bounded local source probe is not proof of hosted runtime or live heartbeat.

The read-only worker-status CLI exposes `heartbeatState` separately from the
provider's `heartbeatStale` boolean. Require `healthy`; missing, pending, failed,
stale and unknown states are not acceptance. A false stale flag alone is not a
successful run. Keep `--require-post-activation-run` for final post-activation
acceptance. The [10 October CLI correction](kurdlove-worker-staging-deploy-2026-09-30.md#c05-heartbeat-status-10-october-2026)
is local status validation, not proof that a live job or alert ran. Bind both the
staging project and the existing CA explicitly before running the CLI; do not
inherit a different project from the local environment or disable TLS checks.

For alert acceptance, record a named recipient, a harmless test-event identifier,
the symbolicated result and actual receipt. Preserve the existing privacy filter;
do not enable replay, screenshots or sensitive payloads to diagnose the test.

For recovery, select an isolated non-production destination and a dated, encrypted
backup. Include separately protected Storage file bytes and verify their ownership
and access rules after restore; database metadata alone is insufficient. Verify
managed-schema customizations and migration history without enabling restored
jobs, webhooks, push, payments or production credentials. Measure recovery time
and recovery-point age against owner-approved objectives, retain redacted evidence,
and keep credentials/private backup contents out of Git and test reports.

Manual logical export is supported without a provider plan upgrade. It still needs
safe key custody, a separately available backup copy and actual restoration proof.
No upgrade, project creation, remote transfer or activation is implied by this
procedure. A same-database temporary copy is not an isolated restore.

### Manual Encrypted Staging Export

The owner selected this route on 10 October 2026. The existing exporter is limited
to `jajzwkfwuoxkvisvznet`, verifies TLS and staging binding, keeps source reads
read-only and refuses unexpected administrators or any cron schedule. Run its
focused checks with `pnpm supabase:backup:check`. It does not restore or activate
anything. Do not substitute the temporary-copy drill for recovery acceptance.

An authorized new export uses `pnpm supabase:staging:encrypted-backup --export
--confirm-project jajzwkfwuoxkvisvznet --pg-bin <verified-PG17-bin-directory>`.
The receipt under `docs/verification` points to its `.kbackup` file in the
Git-ignored `.local/state/c05-backups` directory. Do not export again merely to
continue testing a completed backup. The [10 October archive](kurdlove-worker-staging-deploy-2026-09-30.md#c05-encrypted-backup-10-october-2026)
has already passed independent offline readback; its original counter correction
is recorded separately without overwriting historical evidence.

For recovery tooling, `scripts/lib/encrypted-backup.cjs` opens the versioned
AES-GCM envelope only after authentication succeeds. Obtain only the matching
backup ID's key from Windows Credential Manager (`kurdlove-encrypted-backup`),
verify the receipt hash and encrypted bundle's project/backup IDs, and never log
the key or bundle. The bundle contains the native database archive, role SQL
without passwords and inventory. Native full archive extraction to stdout/memory
is an integrity check, **not** restoration. No SQL should be executed until a
compatible, network-isolated target has been identified and jobs/credentials/
outbound effects are contained. Keep Storage file backup and off-device key/copy
custody separate and explicit; they are not included in this database artifact.

### Encrypted Storage Companion

The [six-file companion and independent readback](kurdlove-worker-staging-deploy-2026-09-30.md#c05-storage-backup-10-october-2026)
are complete for the existing 10 October database archive. Reuse both artifacts;
do not run another export merely to continue the restore exercise.

For a separately authorized later capture, run `pnpm supabase:storage-backup:check`
first, then `pnpm supabase:staging:storage-backup --export --confirm-project
jajzwkfwuoxkvisvznet --database-backup-id <existing-database-backup-id> --pg-bin
<verified-PG17-bin-directory>`. This reads the original archive offline and
compares all bucket/object metadata with staging before and after downloading.
Only exact staging-origin GET requests are allowed, with no redirects, pinned
ETags, length/type limits and per-file integrity checks. Drift, missing bytes,
unsupported object versions or incomplete reads stop acceptance. It does not
upload, delete, modify source metadata, export the database again or restore.

The companion uses a separate random key under the same Windows credential-store
service and its own storage backup ID. Its encrypted manifest binds each file to
the archived ownership/path/version metadata and database archive hash. Public
receipts do not contain user IDs, file names or file contents. Preserve both
encrypted files and both keys. The observed metadata agreement is not an atomic
database/Storage snapshot and the local copies are not off-device protection.

The old Linux registration remains untouched with its directory/disk missing.
The [separate recovery runtime](kurdlove-worker-staging-deploy-2026-09-30.md#c05-recovery-runtime-10-october-2026)
is now installed and has passed empty-database isolation, all eight exact extension
installations and a synthetic archive round trip. Do not repeat installation or
strip extensions. This is not actual backup restoration or off-device protection.

### Isolated Runtime Preflight

Only the dedicated `KurdLove-C05-Recovery` distribution is used. Start its existing
Unix-socket engine with `wsl.exe --distribution KurdLove-C05-Recovery --exec
/usr/local/bin/c05-start-runtime`. Run `pnpm supabase:recovery-runtime:check` for
the local guard suite, then `pnpm supabase:recovery-runtime:probe --check` for the
disposable native fixture. The latter requires Windows/WSL process permission;
it does not request credentials, read backups, restore private data, pull an
unpinned image or contact Supabase. It validates host configuration and container
isolation before starting PostgreSQL, preserves a redacted receipt, and removes
only its exact label-bound container. Finish with `wsl.exe --terminate
KurdLove-C05-Recovery`; never globally shut down or unregister other distributions.

For actual recovery, reuse the two existing encrypted artifacts and separately
stored keys. Validate their hashes before decrypting, keep plaintext out of host
files/logs and contain recovered SQL/roles/jobs inside the no-network target.
Account for Windows paging/disk protection before transferring private data;
tmpfs alone does not establish that guarantee. Keep restored outbound services
disabled. Verify real rows, ownership, policies, managed schemas and all six media
objects rather than treating the synthetic fixture as those acceptance results.

### Windows Private-Data Prerequisite

The [10 October host check](kurdlove-worker-staging-deploy-2026-09-30.md#c05-recovery-host-boundary-10-october-2026)
found active paging with dedicated page-file encryption disabled; underlying
volume protection remains unknown because Windows elevation was not completed.
The initial request and one owner-triggered retry were reported cancelled by
Windows, including after the owner reported selecting Yes. No elevated receipt
was produced. Do not retry it silently, start
private recovery, change global disk/paging settings or schedule a reboot.

When the owner is ready to confirm Windows' normal administrator dialog, run
`scripts/c05-recovery-host-protection.ps1` with elevated Windows rights. This is
read-only except for its non-secret local status receipt; it does not display
recovery keys or install anything. Run `pnpm supabase:recovery-host:check` for the
guard tests and `pnpm supabase:recovery-host:probe --check` to assess the fresh
receipt. Missing, denied, unknown, suspended or stale protection fails closed.
If app-launched elevation does not complete, the owner can open **Windows
PowerShell > Run as administrator** on the PC and run the existing helper:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File 'C:\Users\Lallo\Desktop\codex\1\scripts\c05-recovery-host-protection.ps1'
```

The execution-policy override applies only to this one process. Do not change
execution policy globally or disable UAC. The helper writes only
the non-secret receipt; it does not print recovery keys. Run the receipt
assessment immediately after the helper completes.
The receipt must be at most five minutes old, for the actual workspace volume,
with full conversion and active protectors. The current command targets C: only.

This is a workspace-volume check, not a complete protection or restore command.
Verify any separate paging volumes too. If volume protection is not available,
agree a concrete protected execution route before private processing; do not
silently lower the gate. Configuring page-file encryption alone is not proof
that it is active before the required reboot. Preserve all previous backup and
runtime evidence while this one host prerequisite is unresolved.

### Paired Synthetic Restore Rehearsal

The [paired rehearsal](kurdlove-worker-staging-deploy-2026-09-30.md#c05-paired-restore-rehearsal-10-october-2026)
is delivered. It is separate from real recovery and must not be repeated merely
because Sentry or Windows input is still pending. For a relevant code change,
`pnpm supabase:recovery-restore:check` runs its 31 local guard groups.
`pnpm supabase:recovery-restore:rehearse --synthetic` runs the known-format fixture
in two disposable, isolated clusters using the existing dedicated runtime.
Start and stop only that runtime as described above; the rehearsal removes its
own identity-checked containers. There is deliberately no real-backup argument.

The fixture verifies full role export into a different bootstrap cluster,
database COPY contents and sequence state, relation owners/RLS, matching Storage
metadata and actual file hashes, plus fixture access/constraint enforcement.
Damaged data/files and disabled RLS must be rejected. Unsupported data sections
fail closed; this is not an arbitrary SQL parser. Its duration is not the recovery
time for real KurdLove data. Keep the private backup, Windows, source-specific
managed-schema/access, off-device custody and owner-objective prerequisites in
the current PLAN.md remainder; a synthetic pass cannot close them.

# A06/C05: deployed worker access and operational evidence

Date: 30 September 2026 (Europe/Oslo). This is evidence under the locked
[PLAN.md](../PLAN.md), not another work queue.

## Result

- Staging only: `jajzwkfwuoxkvisvznet`.
- Run `ad6e01b4-0ca1-4f97-8b78-2e8f85249cfa`: **15/15 assertions passed**.
- Ten actual deployed worker requests, all denied; four Auth lifecycle requests.
- One disposable ordinary AAL1 member, removed afterwards. Auth users, sessions,
  profiles, assets, photos and consent residue: all zero for the fixture.
- **6/6 probe safety tests** passed before the live requests.
- No successful privileged worker execution, scheduling, deployment, migration,
  flag, retention, production, administrator or MFA change.
- Both deployed workers remain ACTIVE, version 1, with `verify_jwt: true`.
  ACTIVE means callable deployment, not an enabled scheduled job.

## Verified boundaries

Each of `process-account-deletions` and `process-media-deletions` rejected:

| Request | Observed response |
| --- | --- |
| Missing authorization | 401 |
| Invalid token | 401 |
| Anonymous project key | 401 |
| Real ordinary member token | 403, Super admin access is required |
| Same member plus deliberately invalid worker secret | 403, same denial |

The test cannot send a service-role key, arbitrary token, real worker secret,
different body, alternate function or external origin to a worker endpoint.
Its only service-role operations create/delete the exact disposable Auth fixture.
The invalid secret is shorter than the minimum configured-secret length.
Authorization runs before request processing, queue claims and worker heartbeat.

Separate CLI downloads identified each worker's entrypoint and both shared source
files independently: **6/6 byte comparisons matched**. This avoids the earlier
combined-download limitation for these two workers only. It does not prove remote
dependency bytes, all runtime configuration, or other functions' shared bundles.
The isolated downloads required explicit `--workdir`; initial working-directory
discovery did not produce isolated snapshots. Missing-snapshot safety tests failed
closed before any live request; the snapshots were corrected and all six passed.

Before/after fingerprints, including current schema/data/admin/MFA/flags plus
worker queues, activations, heartbeat rows and schedule metadata, matched:
`3dba84684a31583dfd9f49330223757d06893cc1ba50e4cfb8820a446745d468`.
The intermediate fixture-present state also remained unchanged during denials.
Current migration contract: 191 active / 191 local.

## Operational remainder, not a passing activation

Fresh read-only metadata confirms:

- `pg_cron` exists, **zero jobs**.
- **Zero heartbeat rows** for these two workers.
- **Zero passed account-worker activation records**.
- **Zero due account-deletion requests** at observation time.
- **Six draft retention policies**, still under H01.

The deployed media worker has **no heartbeat recording implementation**, unlike
the account worker. This is a concrete C05 implementation gap: merely enabling
its schedule would not provide a successful-run signal. Prepare and locally test
that correction before separately approved deployment/activation. Review failure
reporting in the same bounded worker path so a failed batch cannot appear healthy.

Do not count the missing schedules as an authorization defect or enable them from
this evidence run. Successful service-secret execution, existing-admin/MFA
acceptance, scheduled runtime, alert recipient/delivery and isolated restore remain
unverified under C03/C05/H03/H08. No sensitive secret values were read for testing
the worker-secret path. No success or failure heartbeat was manufactured.

The earlier A05 local-worker fixture proof and the A06 95/95 media-RPC denial proof
remain valid within their original limits; neither is repeated here. Reconcile
remaining Storage/server coverage with existing evidence before closing A06.

## Evidence

- [HTTP checks, metadata and cleanup](verification/a06-worker-access-2026-09-30/http-results.json)
- [Deployed worker inventory](verification/a06-worker-access-2026-09-30/deployment.json)
- [Probe safety results](verification/a06-worker-access-2026-09-30/probe-safety.tap)
- [Source hashes](verification/a06-worker-access-2026-09-30/source-manifest.json)
- [Deny-only probe](../scripts/a06-stage-worker-access-check.cjs)
- [Probe safety tests](../scripts/stage-worker-access-safety-check.cjs)

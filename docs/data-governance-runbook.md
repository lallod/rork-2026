# Data governance runbook

Procedure reference only. Work order, approval boundaries and status are governed by
[PLAN.md](../PLAN.md#execution), tasks A05/H01. This is not a separate execution plan.

## User export

- The signed-in member opens `Settings > Data & Access > Download My Data`.
- `export_my_data()` creates a private JSON response and a completed audit row in `data_export_requests`.
- Exports are limited to one request per account every 15 minutes.
- The export contains the member's own account data and activity. Internal admin fields, report resolution notes, review identities, push tokens, and legal-consent evidence metadata are excluded.
- The JSON is downloaded in a browser or opened in the native operating-system share sheet. KurdLove does not create a public export URL.

## Account deletion

- A deletion request hides the profile, disables push devices, revokes access, and schedules hard deletion after 30 days.
- `process-account-deletions` removes owned storage objects and then deletes the Supabase Auth identity.
- The database preserves an anonymized completion record identified by `subject_hash`; it must not retain the deleted email, name, raw user id, or user content.
- The worker writes start, success, and failure heartbeat state. Admin reviews this under `Ops Status > Data governance`.
- Admin also shows whether disposable activation passed and whether the daily server-side schedule is active.
- A due, failed, or stale queue is an operational incident. Do not manually delete rows to make the warning disappear.

## Retention approval

- `data_retention_policies` is the machine-readable retention register.
- Seeded rows are drafts and are not published legal policy.
- Exact durations, legal bases, evidence exceptions, billing obligations, and legal-hold handling require legal review before a row can become active.
- The database prevents an unreviewed rule from being marked active.

## Verification

Run:

```powershell
pnpm supabase:target:data-governance-smoke
pnpm supabase:target:deletion-queue-smoke
```

Both scripts run inside database transactions and roll back their test activity.

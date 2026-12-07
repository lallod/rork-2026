# Synthetic User Generator Deploy Runbook

Procedure reference only. Work order, approval boundaries and status are governed by
[PLAN.md](../PLAN.md#execution), tasks A06/C03/H01. This does not authorize deployment
or new synthetic users and is not a separate execution plan.

This runbook is for the KurdLove dating admin only.

The default automatic generator creates hidden synthetic users with the same schema as real users without external AI APIs.
It uses curated KurdLove data pools and locally generated PNG avatars inside Supabase Edge Functions.

External generation is optional later. It must never run from the browser with an exposed provider key.

## Required Secrets

No external AI provider secret is required for the default curated generator.

## Required Functions

Deploy these functions together:

```bash
supabase functions deploy admin-generate-curated-synthetic-users
supabase functions deploy admin-create-synthetic-users
```

`admin-generate-curated-synthetic-users` uses curated local data pools, creates Storage-backed PNG profile images, uploads profile photos to Storage, and delegates database insertion to `admin-create-synthetic-users`.

`admin-create-synthetic-users` validates the same real profile contract, creates hidden users, writes related profile rows, and records admin audit logs.

## Required Checks

Run local code checks:

```bash
pnpm synthetic:deploy-check
pnpm synthetic:deploy-check:strict
pnpm synthetic:edge-smoke
pnpm synthetic:check
pnpm admin:guard
pnpm check
```

Strict mode must pass before relying on curated automatic generation in production.

## Expected Admin Behavior

In the admin dashboard:

1. Open `Synthetic Users`.
2. Choose count, gender mix, and source label.
3. Click `Generate locally + hidden batch`.
4. The function returns a hidden batch id.
5. Review generated users before any public activation.

For the first pilot, click `Generate 100-user curated pilot`. This runs 10 chunks of 10 hidden users and creates 3 generated local profile images per user.

Generated users stay `hidden`. Public activation must remain a separate audited admin workflow.

## Failure Handling

If a future external provider key is missing, that future provider path must stay unavailable. The curated local generator still works.

If Storage upload fails, the Edge Function returns an error and creates nothing.

If candidate validation fails, `admin-create-synthetic-users` blocks the batch and reports missing fields.

If a database write fails after Auth user creation, `admin-create-synthetic-users` deletes that Auth user and writes an `admin_synthetic_candidate_rollback` audit row. Uploaded Storage files are preserved so admins can retry the candidate JSON.

If optional generated posts/questions fail, the base hidden user stays created and the content warning is written to `admin_actions`.

Stories are intentionally skipped until story-media generation uses the same Storage and `media_assets` flow as real story uploads.

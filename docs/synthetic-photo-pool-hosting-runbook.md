# Synthetic Photo Pool Hosting Runbook

Procedure reference only. Work order, approval boundaries and status are governed by
[PLAN.md](../PLAN.md#scope), tasks B01/H01. This does not authorize new synthetic content
or pool expansion and is not a separate execution plan.

KurdLove uses one reviewed realistic pool for internal and synthetic QA profiles. Real users always upload their own photos to private Supabase Storage buckets.

## Active pool

- 40 generated Kurdish-presenting identities
- 4 coherent images per identity
- 160 reviewed WebP files total
- portrait, diaspora lifestyle, Kurdish culture, and full-body/activity scenes
- hosted as static HTTPS files under `/synthetic-pool-realistic-pilot`
- Supabase stores only `external_url` metadata, never duplicate image blobs
- every four-photo set shares one `identity_key` and unique `image_slot` values `0..3`
- assignment is gender-compatible and identity-locked; one profile can never receive multiple faces

The retired 360-image stylized pool and its public admin route were removed. Do not regenerate or re-import that pool.

## Verify

```powershell
pnpm synthetic:photo-pool:realistic-pilot-check
node scripts/synthetic-photo-pool-verify-host.cjs `
  --base-url https://your-domain.com/synthetic-pool-realistic-pilot `
  --manifest docs/synthetic-photo-pool-realistic-pilot-hosted-manifest.csv `
  --all
```

## Import

Dry-run first:

```powershell
pnpm synthetic:photo-pool:finalize -- `
  --base-url https://your-domain.com/synthetic-pool-realistic-pilot
```

Production writes require the explicit confirmation flag:

```powershell
pnpm synthetic:photo-pool:finalize -- `
  --base-url https://your-domain.com/synthetic-pool-realistic-pilot `
  --apply `
  --confirm-production-write `
  --verify-all
```

Synthetic profile creation is disabled in production. The pool may be assigned only after product approval and must never be presented as real-user activity.

Before production import, the manifest must pass the coherent-identity check. A row count alone is not sufficient: every identity needs exactly four ordered photos and one consistent presentation gender.

## Legacy cleanup

The cleanup command targets only old `profile-photos/synthetic/` objects and refuses to proceed if real profiles reference them:

```powershell
pnpm synthetic:photo-pool:cleanup-legacy-storage
pnpm synthetic:photo-pool:cleanup-legacy-storage -- --apply --confirm-delete-legacy-synthetic-storage
```

The new Supabase project contains no Storage objects and no synthetic profiles, so no legacy cleanup is needed there.

# KurdLove media pipeline production runbook

Procedure reference only. Work order, approval boundaries and status are governed by
[PLAN.md](../PLAN.md#execution), tasks A04/A06/L03. Historical rollout stages here do not
authorize any deployment or cleanup and are not a separate execution plan.

Last verified: 2026-08-19

## Purpose

This runbook covers profile-photo storage, optimized variants, private-photo blur,
photo-access requests, moderation, legacy conversion, storage monitoring, and
delayed cleanup. It does not authorize deletion by itself.

## Verified live baseline

- Target project: `eauapgyhgzzasibwfxpp`.
- Storage state: normal.
- Configured storage budget: 1 GiB.
- Total Storage: 54 objects / 25,325,498 bytes (about 24.2 MiB).
- Profile-photo Storage: 4,313,385 bytes (about 4.11 MiB).
- Budget usage: 2.36 percent.
- Active real-user profile-photo assets: 9.
- Pipeline-v2 assets: 9.
- Complete four-variant sets: 9.
- Incomplete sets: 0.
- Legacy real-user photos still requiring conversion: 0.
- Retained legacy originals: 9 / about 3.55 MiB.
- Failed media processing jobs: 0.
- Due media deletion jobs: 0.
- Pending photo moderation rows: 0.
- Anonymous executable media writer RPCs: 0.
- `media_pipeline_v2` is enabled only for QA-01 and QA-02 at 0 percent.
- Blur, moderation and cleanup rollout flags are off.

The nine untracked review candidates shown in the snapshot are the same nine
audited originals retained after conversion. They are not unknown files.

## Non-negotiable safety rules

1. Never remove an original during upload or conversion.
2. Never publish a partially uploaded photo set.
3. Never expose raw private Storage paths to another user.
4. Never trust a client-provided owner id, moderation result, byte size, or path.
5. Never enable cleanup before its worker, secret, dry check, audit trail, and
   rollback drill have all passed.
6. Never delete a retained legacy original merely because it appears untracked.
7. Never migrate synthetic/external-URL photos through the real-user backfill.
8. Never move from one rollout stage to the next while errors, incomplete sets,
   unexpected storage growth, or unresolved privacy complaints exist.

## Access and security boundary

- Anonymous visitors cannot call the resolver, upload finalizer, replacement,
  privacy, photo-access, moderation, migration, cleanup or monitoring RPCs.
- Signed-in members can call only the validated member endpoints. Ownership is
  always derived from `auth.uid()` and never accepted from the client.
- Admin monitoring RPCs require both a signed-in session and `is_admin()`.
- Moderation transactions, legacy conversion and cleanup mutation RPCs are
  service-role-only.
- Trigger/helper functions are not exposed as client RPCs.
- Direct client writes to variant, privacy, access, processing, moderation,
  cleanup and snapshot tables are removed. The limited direct reads still pass
  through row-level security.
- Private v2 profile-photo objects are not publicly readable. The resolver
  chooses the permitted variant and returns a short-lived signed URL without
  returning bucket names or Storage paths.

Run `pnpm supabase:security-boundary-check` after every function migration. A
release is blocked unless `anonymousWriterCount` is zero and the authenticated
writer list contains only reviewed functions.

## Stored image model

Every new real-user profile photo is normalized to JPEG and stored as four
immutable objects under:

`<user-id>/v2/<upload-id>/<kind>.jpg`

| Kind | Longest edge | Maximum bytes | Use |
| --- | ---: | ---: | --- |
| `full` | 1440 px | 1 MiB | Full profile view |
| `card` | 720 px | 512 KiB | Dating cards and profile previews |
| `avatar` | 256 px | 192 KiB | Lists, comments, chat and notifications |
| `blur` | 48 px | 64 KiB | Privacy-protected preview |

Camera metadata is stripped during conversion. The database stores dimensions,
byte size and SHA-256 for every variant. A profile-photo row is updated only
after all four Storage objects exist and pass server-side validation.

Synthetic profile pool images remain external shared URLs. They are deliberately
excluded from this real-user pipeline and do not consume Supabase Storage.

## Rollout controls

The four controls are in Admin > Master Data > Feature flags and their live
status is summarized in Admin > Photo Verification.

| Flag | Purpose | Current state |
| --- | --- | --- |
| `media_pipeline_v2` | Four optimized variants for new uploads | QA-01/QA-02 only, 0 percent |
| `photo_blur_enabled` | Blur-until-match and ask-first privacy | Off |
| `media_moderation_pending` | Review new profile photos before publishing | Off |
| `media_cleanup_enabled` | Process delayed, unreferenced deletion jobs | Off and worker undeployed |

Each flag has these metadata controls:

- `production_ready`: must be true before enabling.
- `rollout_percentage`: deterministic 0-100 allocation per user.
- `qa_user_ids`: optional list of exact user IDs allowed at 0 percent.

The allocation is stable. A user selected at 5 percent remains selected at 25,
50 and 100 percent. A 0 percent rollout affects only the explicit QA allowlist.

## Required rollout order

### Stage 0: frozen baseline

- Keep all four flags off.
- Capture a new storage snapshot in Admin > Photo Verification.
- Confirm `Legacy photos ready = 0`.
- Confirm `Incomplete sets = 0`.
- Confirm processing failures and deletion jobs due are both zero.
- Record total bytes, profile-photo bytes and object count.

Stop if any number differs without a known reason.

### Stage 1: two-account upload preview

Current stage: active for QA-01 (Sara) and QA-02 (Baran). Both accounts are
confirmed internal QA accounts with four complete v2 profile photos. A user
outside the allowlist was verified as excluded.

Apply only to `media_pipeline_v2`:

- Set `production_ready = true`.
- Put two controlled QA user IDs in `qa_user_ids`.
- Set `rollout_percentage = 0`.
- Enable the flag.

For both accounts:

- Upload one portrait from the camera and one from the photo library.
- Replace and reorder several photos.
- Interrupt one upload and verify the old primary remains.
- Verify dating card, profile, avatar, chat and comment rendering.
- Verify four variants and checksums exist for each new asset.
- Verify no original camera file was stored.

Observe for at least one complete test session. Roll back immediately on any
partial set, broken image, owner mismatch or unexplained storage increase.

### Stage 2: private-photo preview

Keep Stage 1 accounts and apply only to `photo_blur_enabled`:

- Set `production_ready = true`.
- Use the same `qa_user_ids`.
- Keep `rollout_percentage = 0`.
- Enable the flag.

Verify every mode with two real sessions:

- Visible: full/card image resolves normally.
- Blur until match: non-match receives only blur; match receives full/card.
- Ask me first: requester sees blur, owner can approve, reject and revoke.
- Blocked users never receive full access.
- Internal bucket/path metadata is absent from responses.
- Native screen-capture protection is tested separately on physical iOS and
  Android devices; web cannot prove native capture behavior.

### Stage 3: moderation preview

Apply only to `media_moderation_pending` after moderator staffing is ready:

- Set `production_ready = true`.
- Use the QA allowlist at 0 percent.
- Enable the flag.

Verify upload -> pending -> admin review -> approve/reject/hidden as one
transactional workflow. Confirm the content queue, photo review, immutable
decision, moderation timeline and admin audit all agree.

Do not roll this out broadly if the moderation queue cannot be serviced within
the documented response time.

### Stage 4: percentage rollout

Roll out upload, blur and moderation separately. Do not advance several flags in
the same observation window.

1. 5 percent for at least 24 hours.
2. 25 percent for at least 24 hours.
3. 50 percent for at least 48 hours.
4. 100 percent only after the prior stage is clean.

At every stage confirm:

- incomplete variant sets = 0;
- failed processing jobs = 0;
- storage growth matches real upload volume;
- no rise in broken-image, privacy or moderation complaints;
- resolver authorization checks remain green;
- web and native crash/error monitoring remains within the release budget.

Remove `qa_user_ids` only after 100 percent has been stable.

### Stage 5: cleanup, last and separate

Do not enable `media_cleanup_enabled` yet.

Before cleanup can be considered:

- obtain explicit production-deletion approval;
- deploy `process-media-deletions`;
- configure a strong `MEDIA_CLEANUP_WORKER_SECRET`;
- verify the worker cannot be called by ordinary users;
- run Admin > Photo Verification > Run safe dry check;
- confirm every eligible row has zero references;
- perform a restore drill from backup;
- define alerting for failed and stuck jobs;
- schedule a tiny first batch and supervise it;
- keep the 14-day profile-photo replacement grace period.

The current cleanup worker is intentionally not deployed or scheduled.

## Retained legacy originals

The nine converted originals are recorded in `media_legacy_migrations` with a
30-day review date. The v2 replacements are live; originals are unchanged.

After the review date:

1. Confirm all nine v2 assets still have four healthy variants.
2. Confirm resolver, dating card, profile, avatar and chat rendering.
3. Confirm the old path is not referenced by any application table.
4. Confirm a backup/restore path exists.
5. Obtain explicit deletion approval.
6. Remove a maximum of one original first, then re-test before any batch.

Until all six are complete, leave the originals in Storage.

## Admin monitoring thresholds

- Normal: below 75 percent of configured budget.
- Warning: 75-89.99 percent.
- Critical: 90-99.99 percent.
- Over limit: 100 percent or more.

Capture a snapshot before and after every rollout change. Review:

- total objects and bytes;
- profile-photo and other-media bytes;
- untracked review candidates;
- migrated and retained-original counts;
- incomplete variant sets;
- pending moderation and access requests;
- failed processing and deletion jobs.

An untracked candidate is evidence for manual review, not permission to delete.

## Rollback

### Upload or UI problem

1. Disable the affected flag.
2. Set its rollout percentage to 0.
3. Leave all uploaded objects and database rows in place.
4. Capture a snapshot and export the failing asset IDs.
5. Diagnose before retrying.

Existing v2 assets continue to resolve when rollout is disabled; disabling the
flag stops new behavior and does not require reverse migration.

### Resolver or privacy problem

1. Disable `photo_blur_enabled` immediately.
2. Keep access-request/grant rows for audit.
3. Confirm blocked-user and RLS boundaries.
4. Re-run the resolver smoke test before a new QA preview.

### Moderation problem

1. Disable `media_moderation_pending` for new uploads.
2. Do not mass-approve the pending queue.
3. Reconcile photo, asset, queue, review, decision and audit records.

### Cleanup problem

1. Disable `media_cleanup_enabled` immediately.
2. Stop the schedule/worker.
3. Do not retry failed deletions automatically.
4. Restore any removed object before changing its database state.

## Cost and performance expectation

The current baseline is about 24.2 MiB, so storage is not a present cost risk.
The optimized profile-photo variants add about 0.56 MiB for the nine migrated
photos while their 3.55 MiB originals are retained. After an approved original
cleanup, profile-photo storage should fall rather than grow.

The app loads `avatar`, `card` or `blur` instead of the full image where
appropriate. This reduces transferred bytes, decode work and memory pressure.
Four stored variants use more object rows than one image, but substantially less
bandwidth than serving a large original everywhere.

## Verification commands

Run from the repository root:

```text
pnpm rork:check
pnpm web:build
pnpm scripts:check
pnpm supabase:security-boundary-check
pnpm supabase:migrations:plan
pnpm supabase:target:media-pipeline-smoke
pnpm supabase:target:media-storage-smoke
pnpm supabase:target:media-rollout-smoke
pnpm supabase:target:media-qa-session-smoke
pnpm supabase:target:profile-photo-backfill
pnpm admin:authenticated-browser-scan -- --screenshots
pnpm admin:authenticated-browser-scan -- --accessibility
pnpm --dir rork-2026-main/expo web:release-smoke
```

Expected backfill result after conversion: zero candidates.

## External release work still required

This media implementation does not replace these launch requirements:

- physical iPhone and Android tests for camera/library permissions, memory,
  capture protection and push notifications;
- Sentry organization/project values and production monitoring credentials;
- App Store / Play Store signing and review assets;
- live payment provider, webhooks, receipts, refunds and store billing review;
- legal approval of privacy, retention, synthetic-profile disclosure and terms;
- a documented on-call owner for moderation, privacy requests and incidents.

These external items must be completed before a public store release even when
all local and browser tests are green.

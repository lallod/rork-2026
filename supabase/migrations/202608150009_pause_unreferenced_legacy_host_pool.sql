-- Retire the unreferenced coherent-30 host rows before the corresponding
-- legacy directory is excluded from the public worker bundle. The guards keep
-- the rows available if any assignment or isolated beta profile still uses it.

update public.synthetic_photo_pool photo
set status = 'paused'
where photo.deleted_at is null
  and photo.external_url like '%/synthetic-pool-coherent-30/%'
  and not exists (
    select 1
    from public.synthetic_profile_photo_assignments assignment
    where assignment.pool_photo_id = photo.id
  )
  and not exists (
    select 1
    from public.beta_synthetic_profiles beta
    where beta.photo_identity_key = photo.identity_key
      and beta.status = 'available'
  );

insert into public.admin_actions (admin_id, action, target_type, metadata)
select
  null,
  'pause_unreferenced_legacy_host_pool',
  'synthetic_photo_pool',
  jsonb_build_object(
    'host_folder', 'synthetic-pool-coherent-30',
    'paused_rows', count(*),
    'reason', 'Excluded from public worker bundle after zero-reference verification'
  )
from public.synthetic_photo_pool
where deleted_at is null
  and status = 'paused'
  and external_url like '%/synthetic-pool-coherent-30/%';

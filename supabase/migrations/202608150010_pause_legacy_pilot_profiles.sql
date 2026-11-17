-- Pause legacy presentation profiles before their pilot images are removed
-- from the public Worker bundle. Source files remain local for rollback.

update public.beta_synthetic_profiles beta
set status = 'paused'
where beta.status = 'available'
  and exists (
    select 1
    from public.synthetic_photo_pool photo
    where photo.identity_key = beta.photo_identity_key
      and photo.deleted_at is null
      and photo.external_url like '%/synthetic-pool-realistic-pilot/%'
  );

update public.synthetic_photo_pool photo
set status = 'paused'
where photo.deleted_at is null
  and photo.external_url like '%/synthetic-pool-realistic-pilot/%'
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
  'pause_legacy_pilot_profiles',
  'beta_synthetic_profiles',
  jsonb_build_object(
    'host_folder', 'synthetic-pool-realistic-pilot',
    'paused_profiles', (
      select count(*)
      from public.beta_synthetic_profiles beta
      where beta.status = 'paused'
        and exists (
          select 1
          from public.synthetic_photo_pool photo
          where photo.identity_key = beta.photo_identity_key
            and photo.external_url like '%/synthetic-pool-realistic-pilot/%'
        )
    ),
    'reason', 'Replaced by compact disclosed AI pool before public Worker deployment'
  );

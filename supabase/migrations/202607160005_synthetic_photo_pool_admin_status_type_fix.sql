-- Fix numeric aggregate casts in admin_synthetic_photo_pool_status.

create or replace function public.admin_synthetic_photo_pool_status(
  requested_photos_per_profile integer default 4
)
returns table (
  synthetic_profiles bigint,
  photos_per_profile integer,
  required_assignments bigint,
  available_pool_photos bigint,
  total_pool_capacity bigint,
  current_assignments bigint,
  assigned_profiles bigint,
  synthetic_external_profile_photo_rows bigint,
  real_profile_photo_rows_using_legacy_synthetic bigint,
  real_media_asset_rows_using_legacy_synthetic bigint,
  old_synthetic_storage_files bigint,
  old_synthetic_storage_bytes bigint,
  ready_for_assign_sync boolean,
  ready_for_legacy_cleanup boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  normalized_photos_per_profile integer := least(greatest(coalesce(requested_photos_per_profile, 4), 1), 6);
begin
  if auth.role() <> 'service_role' and not public.is_admin() then
    raise exception 'Admin access required';
  end if;

  return query
  with stats as (
    select
      (select count(*) from public.profiles where is_synthetic_user = true and deleted_at is null)::bigint as synthetic_profiles,
      (select count(*) from public.synthetic_photo_pool where status = 'available' and deleted_at is null and (external_url is not null or storage_path is not null))::bigint as available_pool_photos,
      (select coalesce(sum(max_profile_assignments), 0)::bigint from public.synthetic_photo_pool where status = 'available' and deleted_at is null and (external_url is not null or storage_path is not null)) as total_pool_capacity,
      (select count(*) from public.synthetic_profile_photo_assignments)::bigint as current_assignments,
      (select count(distinct user_id) from public.synthetic_profile_photo_assignments)::bigint as assigned_profiles,
      (
        select count(*)::bigint
        from public.profile_photos pp
        join public.profiles p on p.user_id = pp.user_id
        where p.is_synthetic_user = true
          and pp.deleted_at is null
          and pp.external_url is not null
      ) as synthetic_external_profile_photo_rows,
      (
        select count(*)::bigint
        from public.profile_photos pp
        join public.profiles p on p.user_id = pp.user_id
        where coalesce(p.is_synthetic_user, false) = false
          and pp.deleted_at is null
          and pp.storage_path like 'synthetic/%'
      ) as real_profile_photo_rows_using_legacy_synthetic,
      (
        select count(*)::bigint
        from public.media_assets ma
        join public.profiles p on p.user_id = ma.owner_id
        where coalesce(p.is_synthetic_user, false) = false
          and ma.deleted_at is null
          and ma.storage_path like 'synthetic/%'
      ) as real_media_asset_rows_using_legacy_synthetic,
      (select count(*)::bigint from storage.objects where bucket_id = 'profile-photos' and name like 'synthetic/%') as old_synthetic_storage_files,
      (select coalesce(sum(coalesce((metadata->>'size')::bigint, 0)), 0)::bigint from storage.objects where bucket_id = 'profile-photos' and name like 'synthetic/%') as old_synthetic_storage_bytes
  )
  select
    stats.synthetic_profiles,
    normalized_photos_per_profile,
    (stats.synthetic_profiles * normalized_photos_per_profile)::bigint as required_assignments,
    stats.available_pool_photos,
    stats.total_pool_capacity,
    stats.current_assignments,
    stats.assigned_profiles,
    stats.synthetic_external_profile_photo_rows,
    stats.real_profile_photo_rows_using_legacy_synthetic,
    stats.real_media_asset_rows_using_legacy_synthetic,
    stats.old_synthetic_storage_files,
    stats.old_synthetic_storage_bytes,
    (stats.total_pool_capacity >= (stats.synthetic_profiles * normalized_photos_per_profile)) as ready_for_assign_sync,
    (
      stats.total_pool_capacity >= (stats.synthetic_profiles * normalized_photos_per_profile)
      and stats.assigned_profiles >= stats.synthetic_profiles
      and stats.current_assignments >= (stats.synthetic_profiles * normalized_photos_per_profile)
      and stats.synthetic_external_profile_photo_rows >= (stats.synthetic_profiles * normalized_photos_per_profile)
      and stats.real_profile_photo_rows_using_legacy_synthetic = 0
      and stats.real_media_asset_rows_using_legacy_synthetic = 0
    ) as ready_for_legacy_cleanup
  from stats;
end;
$$;

grant execute on function public.admin_synthetic_photo_pool_status(integer) to authenticated, service_role;

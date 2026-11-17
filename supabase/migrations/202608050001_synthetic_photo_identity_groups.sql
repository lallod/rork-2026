-- Keep every synthetic profile photo set tied to one coherent fictional identity.

alter table public.synthetic_photo_pool
  add column if not exists identity_key text,
  add column if not exists image_slot integer;

update public.synthetic_photo_pool
set
  identity_key = coalesce(
    identity_key,
    substring(
      regexp_replace(coalesce(external_url, storage_path, ''), '^.*/', '')
      from '^(.+)-[1-6]-[^/]+$'
    )
  ),
  image_slot = coalesce(
    image_slot,
    nullif(
      substring(
        regexp_replace(coalesce(external_url, storage_path, ''), '^.*/', '')
        from '^.+-([1-6])-[^/]+$'
      ),
      ''
    )::integer - 1
  )
where identity_key is null or image_slot is null;

do $$
begin
  alter table public.synthetic_photo_pool
    add constraint synthetic_photo_pool_identity_key_check
    check (identity_key is null or char_length(btrim(identity_key)) > 0);
exception when duplicate_object then null;
end $$;

do $$
begin
  alter table public.synthetic_photo_pool
    add constraint synthetic_photo_pool_image_slot_check
    check (image_slot is null or image_slot between 0 and 5);
exception when duplicate_object then null;
end $$;

do $$
begin
  alter table public.synthetic_photo_pool
    add constraint synthetic_photo_pool_identity_pair_check
    check ((identity_key is null) = (image_slot is null));
exception when duplicate_object then null;
end $$;

create unique index if not exists synthetic_photo_pool_identity_slot_unique_idx
  on public.synthetic_photo_pool(identity_key, image_slot)
  where identity_key is not null and image_slot is not null and deleted_at is null;

create index if not exists synthetic_photo_pool_identity_assignment_idx
  on public.synthetic_photo_pool(status, presentation_gender, identity_key, image_slot)
  where identity_key is not null and image_slot is not null and deleted_at is null;

create or replace function public.assign_synthetic_photo_pool(
  photos_per_profile integer default 4,
  clear_existing boolean default true
)
returns table (
  assigned_profiles integer,
  inserted_assignments integer,
  available_pool_photos integer,
  required_min_pool_photos integer
)
language plpgsql
security definer
set search_path = public
as $$
declare
  normalized_photos_per_profile integer := least(greatest(coalesce(photos_per_profile, 4), 1), 6);
  pool_count integer := 0;
  profile_count integer := 0;
  inserted_count integer := 0;
  identity_safe_capacity bigint := 0;
  required_capacity bigint := 0;
  under_capacity_genders integer := 0;
begin
  if not public.can_manage_synthetic_photo_pool() then
    raise exception 'Only active admins or trusted server operators can assign synthetic photo pool images.';
  end if;

  with pool_rows as (
    select
      spp.identity_key,
      spp.image_slot,
      case lower(btrim(spp.presentation_gender))
        when 'woman' then 'female'
        when 'man' then 'male'
        else lower(btrim(spp.presentation_gender))
      end as normalized_gender,
      spp.max_profile_assignments
    from public.synthetic_photo_pool spp
    where spp.status = 'available'
      and spp.deleted_at is null
      and spp.identity_key is not null
      and spp.image_slot between 0 and normalized_photos_per_profile - 1
      and (spp.storage_path is not null or spp.external_url is not null)
  ),
  complete_identities as (
    select
      pr.identity_key,
      pr.normalized_gender,
      min(pr.max_profile_assignments)::integer as profile_capacity,
      count(*)::integer as photo_count
    from pool_rows pr
    group by pr.identity_key, pr.normalized_gender
    having count(*) = normalized_photos_per_profile
      and count(distinct pr.image_slot) = normalized_photos_per_profile
      and min(pr.image_slot) = 0
      and max(pr.image_slot) = normalized_photos_per_profile - 1
  ),
  profile_gender as (
    select lower(btrim(p.gender)) as normalized_gender, count(*)::bigint as required_profiles
    from public.profiles p
    where p.is_synthetic_user = true and p.deleted_at is null
    group by lower(btrim(p.gender))
  ),
  capacity_gender as (
    select ci.normalized_gender, sum(ci.profile_capacity)::bigint as available_profiles
    from complete_identities ci
    group by ci.normalized_gender
  )
  select
    (select coalesce(sum(ci.photo_count), 0)::integer from complete_identities ci),
    (select coalesce(sum(ci.profile_capacity::bigint * normalized_photos_per_profile), 0)::bigint from complete_identities ci),
    (select coalesce(sum(pg.required_profiles), 0)::integer from profile_gender pg),
    (
      select count(*)::integer
      from profile_gender pg
      left join capacity_gender cg using (normalized_gender)
      where coalesce(cg.available_profiles, 0) < pg.required_profiles
    )
  into pool_count, identity_safe_capacity, profile_count, under_capacity_genders;

  required_capacity := profile_count::bigint * normalized_photos_per_profile::bigint;

  if pool_count < normalized_photos_per_profile then
    raise exception 'Synthetic photo pool needs at least one complete % photo identity.', normalized_photos_per_profile;
  end if;

  if identity_safe_capacity < required_capacity then
    raise exception 'Identity-safe synthetic photo capacity is too small: % available assignments for % required.', identity_safe_capacity, required_capacity;
  end if;

  if under_capacity_genders > 0 then
    raise exception 'Identity-safe synthetic photo capacity is insufficient for % profile gender group(s).', under_capacity_genders;
  end if;

  if clear_existing then
    delete from public.synthetic_profile_photo_assignments sppa
    using public.profiles p
    where p.user_id = sppa.user_id
      and p.is_synthetic_user = true;
  end if;

  with pool_rows as (
    select
      spp.identity_key,
      spp.image_slot,
      case lower(btrim(spp.presentation_gender))
        when 'woman' then 'female'
        when 'man' then 'male'
        else lower(btrim(spp.presentation_gender))
      end as normalized_gender,
      spp.max_profile_assignments
    from public.synthetic_photo_pool spp
    where spp.status = 'available'
      and spp.deleted_at is null
      and spp.identity_key is not null
      and spp.image_slot between 0 and normalized_photos_per_profile - 1
      and (spp.storage_path is not null or spp.external_url is not null)
  ),
  complete_identities as (
    select
      pr.identity_key,
      pr.normalized_gender,
      min(pr.max_profile_assignments)::integer as profile_capacity
    from pool_rows pr
    group by pr.identity_key, pr.normalized_gender
    having count(*) = normalized_photos_per_profile
      and count(distinct pr.image_slot) = normalized_photos_per_profile
      and min(pr.image_slot) = 0
      and max(pr.image_slot) = normalized_photos_per_profile - 1
  ),
  identity_capacity as (
    select
      ci.identity_key,
      ci.normalized_gender,
      row_number() over (
        partition by ci.normalized_gender
        order by capacity_slot, ci.identity_key
      ) as assignment_index
    from complete_identities ci
    cross join lateral generate_series(1, ci.profile_capacity) as capacity(capacity_slot)
  ),
  synthetic_profiles as (
    select
      p.user_id,
      lower(btrim(p.gender)) as normalized_gender,
      row_number() over (
        partition by lower(btrim(p.gender))
        order by p.created_at, p.user_id
      ) as assignment_index
    from public.profiles p
    where p.is_synthetic_user = true
      and p.deleted_at is null
  ),
  assigned_identities as (
    select sp.user_id, ic.identity_key
    from synthetic_profiles sp
    join identity_capacity ic
      on ic.normalized_gender = sp.normalized_gender
     and ic.assignment_index = sp.assignment_index
  ),
  desired as (
    select
      ai.user_id,
      spp.id as pool_photo_id,
      spp.image_slot as sort_order
    from assigned_identities ai
    join public.synthetic_photo_pool spp
      on spp.identity_key = ai.identity_key
     and spp.image_slot between 0 and normalized_photos_per_profile - 1
     and spp.status = 'available'
     and spp.deleted_at is null
     and (spp.storage_path is not null or spp.external_url is not null)
  ),
  inserted as (
    insert into public.synthetic_profile_photo_assignments (
      user_id,
      pool_photo_id,
      sort_order,
      is_primary
    )
    select
      desired.user_id,
      desired.pool_photo_id,
      desired.sort_order,
      desired.sort_order = 0
    from desired
    on conflict (user_id, sort_order) do update
      set pool_photo_id = excluded.pool_photo_id,
          is_primary = excluded.is_primary
    returning 1
  )
  select count(*) into inserted_count from inserted;

  if inserted_count < required_capacity then
    raise exception 'Identity-safe assignment inserted % rows, expected %. Check complete identity groups and presentation-gender capacity.', inserted_count, required_capacity;
  end if;

  return query select profile_count, inserted_count, pool_count, normalized_photos_per_profile;
end;
$$;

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
  with pool_rows as (
    select
      spp.identity_key,
      spp.image_slot,
      case lower(btrim(spp.presentation_gender))
        when 'woman' then 'female'
        when 'man' then 'male'
        else lower(btrim(spp.presentation_gender))
      end as normalized_gender,
      spp.max_profile_assignments
    from public.synthetic_photo_pool spp
    where spp.status = 'available'
      and spp.deleted_at is null
      and spp.identity_key is not null
      and spp.image_slot between 0 and normalized_photos_per_profile - 1
      and (spp.external_url is not null or spp.storage_path is not null)
  ),
  complete_identities as (
    select
      pr.identity_key,
      pr.normalized_gender,
      min(pr.max_profile_assignments)::bigint as profile_capacity,
      count(*)::bigint as photo_count
    from pool_rows pr
    group by pr.identity_key, pr.normalized_gender
    having count(*) = normalized_photos_per_profile
      and count(distinct pr.image_slot) = normalized_photos_per_profile
      and min(pr.image_slot) = 0
      and max(pr.image_slot) = normalized_photos_per_profile - 1
  ),
  profile_gender as (
    select lower(btrim(p.gender)) as normalized_gender, count(*)::bigint as required_profiles
    from public.profiles p
    where p.is_synthetic_user = true and p.deleted_at is null
    group by lower(btrim(p.gender))
  ),
  capacity_gender as (
    select ci.normalized_gender, sum(ci.profile_capacity)::bigint as available_profiles
    from complete_identities ci
    group by ci.normalized_gender
  ),
  gender_safety as (
    select count(*) filter (where coalesce(cg.available_profiles, 0) < pg.required_profiles)::integer as under_capacity_genders
    from profile_gender pg
    left join capacity_gender cg using (normalized_gender)
  ),
  pool_stats as (
    select
      coalesce(sum(photo_count), 0)::bigint as available_pool_photos,
      coalesce(sum(profile_capacity * normalized_photos_per_profile), 0)::bigint as total_pool_capacity,
      (select under_capacity_genders from gender_safety) as under_capacity_genders
    from complete_identities
  ),
  stats as (
    select
      (select count(*) from public.profiles where is_synthetic_user = true and deleted_at is null) as synthetic_profiles,
      pool_stats.available_pool_photos,
      pool_stats.total_pool_capacity,
      pool_stats.under_capacity_genders,
      (select count(*) from public.synthetic_profile_photo_assignments) as current_assignments,
      (select count(distinct user_id) from public.synthetic_profile_photo_assignments) as assigned_profiles,
      (
        select count(*)
        from public.profile_photos pp
        join public.profiles p on p.user_id = pp.user_id
        where p.is_synthetic_user = true
          and pp.deleted_at is null
          and pp.external_url is not null
      ) as synthetic_external_profile_photo_rows,
      (
        select count(*)
        from public.profile_photos pp
        join public.profiles p on p.user_id = pp.user_id
        where coalesce(p.is_synthetic_user, false) = false
          and pp.deleted_at is null
          and pp.storage_path like 'synthetic/%'
      ) as real_profile_photo_rows_using_legacy_synthetic,
      (
        select count(*)
        from public.media_assets ma
        join public.profiles p on p.user_id = ma.owner_id
        where coalesce(p.is_synthetic_user, false) = false
          and ma.deleted_at is null
          and ma.storage_path like 'synthetic/%'
      ) as real_media_asset_rows_using_legacy_synthetic,
      (select count(*) from storage.objects where bucket_id = 'profile-photos' and name like 'synthetic/%') as old_synthetic_storage_files,
      (select coalesce(sum(coalesce((metadata->>'size')::bigint, 0)), 0) from storage.objects where bucket_id = 'profile-photos' and name like 'synthetic/%') as old_synthetic_storage_bytes
    from pool_stats
  )
  select
    stats.synthetic_profiles::bigint,
    normalized_photos_per_profile,
    (stats.synthetic_profiles * normalized_photos_per_profile)::bigint,
    stats.available_pool_photos,
    stats.total_pool_capacity,
    stats.current_assignments::bigint,
    stats.assigned_profiles::bigint,
    stats.synthetic_external_profile_photo_rows::bigint,
    stats.real_profile_photo_rows_using_legacy_synthetic::bigint,
    stats.real_media_asset_rows_using_legacy_synthetic::bigint,
    stats.old_synthetic_storage_files::bigint,
    stats.old_synthetic_storage_bytes::bigint,
    (
      stats.total_pool_capacity >= (stats.synthetic_profiles * normalized_photos_per_profile)
      and stats.under_capacity_genders = 0
    ) as ready_for_assign_sync,
    (
      stats.total_pool_capacity >= (stats.synthetic_profiles * normalized_photos_per_profile)
      and stats.under_capacity_genders = 0
      and stats.assigned_profiles >= stats.synthetic_profiles
      and stats.current_assignments >= (stats.synthetic_profiles * normalized_photos_per_profile)
      and stats.synthetic_external_profile_photo_rows >= (stats.synthetic_profiles * normalized_photos_per_profile)
      and stats.real_profile_photo_rows_using_legacy_synthetic = 0
      and stats.real_media_asset_rows_using_legacy_synthetic = 0
    ) as ready_for_legacy_cleanup
  from stats;
end;
$$;

grant execute on function public.assign_synthetic_photo_pool(integer, boolean) to authenticated;
grant execute on function public.admin_synthetic_photo_pool_status(integer) to authenticated, service_role;

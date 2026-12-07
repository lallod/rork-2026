create or replace function public.can_manage_synthetic_photo_pool()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select
    public.is_admin()
    or coalesce(auth.role(), '') = 'service_role'
    or session_user = 'postgres';
$$;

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
  pool_count integer;
  profile_count integer;
  inserted_count integer := 0;
  total_capacity bigint;
  required_capacity bigint;
begin
  if not public.can_manage_synthetic_photo_pool() then
    raise exception 'Only active admins or trusted server operators can assign synthetic photo pool images.';
  end if;

  select
    count(*),
    coalesce(sum(spp.max_profile_assignments), 0)
  into pool_count, total_capacity
  from public.synthetic_photo_pool spp
  where spp.status = 'available'
    and spp.deleted_at is null
    and (spp.storage_path is not null or spp.external_url is not null);

  select count(*) into profile_count
  from public.profiles p
  where p.is_synthetic_user = true
    and p.deleted_at is null;

  required_capacity := profile_count::bigint * normalized_photos_per_profile::bigint;

  if pool_count < normalized_photos_per_profile then
    raise exception 'Synthetic photo pool needs at least % available photos.', normalized_photos_per_profile;
  end if;

  if total_capacity < required_capacity then
    raise exception 'Synthetic photo pool capacity is too small: % available slots for % required assignments.', total_capacity, required_capacity;
  end if;

  if clear_existing then
    delete from public.synthetic_profile_photo_assignments sppa
    using public.profiles p
    where p.user_id = sppa.user_id
      and p.is_synthetic_user = true;
  end if;

  with synthetic_profiles as (
    select
      p.user_id,
      row_number() over (order by p.created_at, p.user_id) - 1 as profile_index
    from public.profiles p
    where p.is_synthetic_user = true
      and p.deleted_at is null
  ),
  pool as (
    select
      spp.id,
      spp.max_profile_assignments,
      row_number() over (order by spp.category, spp.created_at, spp.id) - 1 as pool_index,
      count(*) over () as total_pool
    from public.synthetic_photo_pool spp
    where spp.status = 'available'
      and spp.deleted_at is null
      and (spp.storage_path is not null or spp.external_url is not null)
  ),
  desired as (
    select
      sp.user_id,
      slot.sort_order,
      pool.id as pool_photo_id,
      row_number() over (partition by pool.id order by sp.profile_index, slot.sort_order) as pool_use_rank
    from synthetic_profiles sp
    cross join generate_series(0, normalized_photos_per_profile - 1) as slot(sort_order)
    join pool on pool.pool_index = ((sp.profile_index * normalized_photos_per_profile + slot.sort_order) % pool.total_pool)
  ),
  inserted as (
    insert into public.synthetic_profile_photo_assignments (user_id, pool_photo_id, sort_order, is_primary)
    select
      desired.user_id,
      desired.pool_photo_id,
      desired.sort_order,
      desired.sort_order = 0
    from desired
    join public.synthetic_photo_pool spp on spp.id = desired.pool_photo_id
    where desired.pool_use_rank <= spp.max_profile_assignments
    on conflict (user_id, sort_order) do update
      set pool_photo_id = excluded.pool_photo_id,
          is_primary = excluded.is_primary
    returning 1
  )
  select count(*) into inserted_count from inserted;

  if inserted_count < required_capacity then
    raise exception 'Synthetic photo assignment inserted % rows, expected %.', inserted_count, required_capacity;
  end if;

  return query select profile_count, inserted_count, pool_count, normalized_photos_per_profile;
end;
$$;

create or replace function public.sync_synthetic_profile_photos_from_pool()
returns table (
  hidden_old_photo_rows integer,
  inserted_photo_rows integer
)
language plpgsql
security definer
set search_path = public
as $$
declare
  hidden_count integer := 0;
  inserted_count integer := 0;
begin
  if not public.can_manage_synthetic_photo_pool() then
    raise exception 'Only active admins or trusted server operators can sync synthetic profile photos.';
  end if;

  update public.profile_photos pp
  set deleted_at = coalesce(pp.deleted_at, now()),
      status = 'hidden',
      is_primary = false
  from public.profiles p
  where p.user_id = pp.user_id
    and p.is_synthetic_user = true
    and pp.deleted_at is null
    and (
      pp.storage_path like 'synthetic/%'
      or pp.media_asset_id is not null
      or pp.external_url is not null
    );
  get diagnostics hidden_count = row_count;

  insert into public.profile_photos (
    user_id,
    media_asset_id,
    storage_path,
    external_url,
    sort_order,
    is_primary,
    status
  )
  select
    sppa.user_id,
    spp.media_asset_id,
    spp.storage_path,
    spp.external_url,
    sppa.sort_order,
    sppa.is_primary,
    'hidden'::public.moderation_status
  from public.synthetic_profile_photo_assignments sppa
  join public.synthetic_photo_pool spp on spp.id = sppa.pool_photo_id
  join public.profiles p on p.user_id = sppa.user_id
  where p.is_synthetic_user = true
    and p.deleted_at is null
    and spp.deleted_at is null
    and spp.status = 'available';
  get diagnostics inserted_count = row_count;

  return query select hidden_count, inserted_count;
end;
$$;

grant execute on function public.can_manage_synthetic_photo_pool() to authenticated;
grant execute on function public.assign_synthetic_photo_pool(integer, boolean) to authenticated;
grant execute on function public.sync_synthetic_profile_photos_from_pool() to authenticated;

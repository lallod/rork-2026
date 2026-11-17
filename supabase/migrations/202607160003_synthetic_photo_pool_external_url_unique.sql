create unique index if not exists synthetic_photo_pool_external_url_unique_idx
  on public.synthetic_photo_pool(external_url)
  where external_url is not null and deleted_at is null;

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
  if not public.is_admin() then
    raise exception 'Only active real admins can assign synthetic photo pool images.';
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

-- Shared synthetic photo pool.
-- Synthetic profiles can keep rich profile data without storing thousands of
-- duplicate profile-photo objects. One uploaded pool image can be assigned to
-- many hidden synthetic profiles.

create table if not exists public.synthetic_photo_pool (
  id uuid primary key default gen_random_uuid(),
  media_asset_id uuid references public.media_assets(id) on delete set null,
  bucket public.media_bucket not null default 'profile-photos',
  storage_path text,
  external_url text,
  category text not null default 'portrait',
  presentation_gender text,
  country_scope text[] not null default array['global']::text[],
  tags text[] not null default '{}'::text[],
  max_profile_assignments integer not null default 80,
  status text not null default 'available',
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint synthetic_photo_pool_status_check check (status in ('available', 'paused', 'retired')),
  constraint synthetic_photo_pool_category_check check (category in ('portrait', 'full_body', 'lifestyle', 'travel', 'culture', 'service', 'other')),
  constraint synthetic_photo_pool_capacity_check check (max_profile_assignments between 1 and 1000),
  constraint synthetic_photo_pool_has_media check (
    deleted_at is not null
    or (bucket is not null and storage_path is not null)
    or external_url is not null
  ),
  constraint synthetic_photo_pool_external_url_https check (external_url is null or external_url ~* '^https://')
);

create unique index if not exists synthetic_photo_pool_storage_path_idx
  on public.synthetic_photo_pool(bucket, storage_path)
  where storage_path is not null and deleted_at is null;

create index if not exists synthetic_photo_pool_available_idx
  on public.synthetic_photo_pool(status, category, presentation_gender, created_at)
  where deleted_at is null;

create table if not exists public.synthetic_profile_photo_assignments (
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  pool_photo_id uuid not null references public.synthetic_photo_pool(id) on delete restrict,
  sort_order integer not null,
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (user_id, sort_order),
  constraint synthetic_profile_photo_assignments_sort_order_check check (sort_order between 0 and 5)
);

create unique index if not exists synthetic_profile_photo_assignments_one_primary_idx
  on public.synthetic_profile_photo_assignments(user_id)
  where is_primary;

create index if not exists synthetic_profile_photo_assignments_pool_idx
  on public.synthetic_profile_photo_assignments(pool_photo_id);

alter table public.synthetic_photo_pool enable row level security;
alter table public.synthetic_profile_photo_assignments enable row level security;

drop policy if exists "synthetic_photo_pool_admin_select" on public.synthetic_photo_pool;
create policy "synthetic_photo_pool_admin_select" on public.synthetic_photo_pool
for select using (public.is_admin());

drop policy if exists "synthetic_photo_pool_admin_insert" on public.synthetic_photo_pool;
create policy "synthetic_photo_pool_admin_insert" on public.synthetic_photo_pool
for insert with check (public.is_admin());

drop policy if exists "synthetic_photo_pool_admin_update" on public.synthetic_photo_pool;
create policy "synthetic_photo_pool_admin_update" on public.synthetic_photo_pool
for update using (public.is_admin()) with check (public.is_admin());

drop policy if exists "synthetic_profile_photo_assignments_admin_select" on public.synthetic_profile_photo_assignments;
create policy "synthetic_profile_photo_assignments_admin_select" on public.synthetic_profile_photo_assignments
for select using (public.is_admin());

drop policy if exists "synthetic_profile_photo_assignments_admin_insert" on public.synthetic_profile_photo_assignments;
create policy "synthetic_profile_photo_assignments_admin_insert" on public.synthetic_profile_photo_assignments
for insert with check (public.is_admin());

drop policy if exists "synthetic_profile_photo_assignments_admin_update" on public.synthetic_profile_photo_assignments;
create policy "synthetic_profile_photo_assignments_admin_update" on public.synthetic_profile_photo_assignments
for update using (public.is_admin()) with check (public.is_admin());

drop policy if exists "synthetic_profile_photo_assignments_admin_delete" on public.synthetic_profile_photo_assignments;
create policy "synthetic_profile_photo_assignments_admin_delete" on public.synthetic_profile_photo_assignments
for delete using (public.is_admin());

create or replace function public.synthetic_photo_pool_usage()
returns table (
  pool_photo_id uuid,
  assignment_count bigint,
  max_profile_assignments integer,
  remaining_assignments bigint
)
language sql
stable
security definer
set search_path = public
as $$
  select
    spp.id as pool_photo_id,
    count(sppa.user_id) as assignment_count,
    spp.max_profile_assignments,
    greatest(spp.max_profile_assignments::bigint - count(sppa.user_id), 0) as remaining_assignments
  from public.synthetic_photo_pool spp
  left join public.synthetic_profile_photo_assignments sppa on sppa.pool_photo_id = spp.id
  where spp.deleted_at is null
  group by spp.id, spp.max_profile_assignments;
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
begin
  if not public.is_admin() then
    raise exception 'Only active real admins can assign synthetic photo pool images.';
  end if;

  select count(*) into pool_count
  from public.synthetic_photo_pool spp
  where spp.status = 'available'
    and spp.deleted_at is null
    and (spp.storage_path is not null or spp.external_url is not null);

  select count(*) into profile_count
  from public.profiles p
  where p.is_synthetic_user = true
    and p.deleted_at is null;

  if pool_count < normalized_photos_per_profile then
    raise exception 'Synthetic photo pool needs at least % available photos.', normalized_photos_per_profile;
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
      true as is_primary,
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
  if not public.is_admin() then
    raise exception 'Only active real admins can sync synthetic profile photos.';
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

grant execute on function public.synthetic_photo_pool_usage() to authenticated;
grant execute on function public.assign_synthetic_photo_pool(integer, boolean) to authenticated;
grant execute on function public.sync_synthetic_profile_photos_from_pool() to authenticated;

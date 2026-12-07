-- Hard public profile gate for dating/community visibility.
-- Own profile and admin access remain separate from public visibility.

create or replace function public.has_approved_primary_profile_photo(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profile_photos pp
    where pp.user_id = target_user_id
      and pp.is_primary = true
      and pp.status = 'approved'
      and pp.deleted_at is null
  );
$$;

create or replace function public.has_resolved_public_location(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_locations ul
    where ul.user_id = target_user_id
      and char_length(trim(coalesce(ul.city, ''))) >= 2
      and char_length(trim(coalesce(ul.country, ''))) >= 2
      and ul.latitude is not null
      and ul.longitude is not null
  );
$$;

create or replace function public.is_public_dating_profile(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.user_id = target_user_id
      and p.status = 'active'
      and p.profile_visibility = 'everyone'
      and p.profile_completed_at is not null
      and p.deleted_at is null
      and char_length(trim(coalesce(p.display_name, ''))) >= 2
      and p.birthday is not null
      and p.birthday <= (current_date - interval '18 years')
      and char_length(trim(coalesce(p.gender, ''))) >= 1
      and char_length(trim(coalesce(p.bio, ''))) >= 12
      and char_length(trim(coalesce(p.about, ''))) >= 24
      and coalesce(array_length(p.interests, 1), 0) >= 3
      and public.has_resolved_public_location(p.user_id)
      and public.has_approved_primary_profile_photo(p.user_id)
  );
$$;

create or replace function public.profile_meets_minimum_completion(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_public_dating_profile(target_user_id);
$$;

create or replace function public.is_active_profile(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_public_dating_profile(target_user_id);
$$;

drop policy if exists "profiles_select_visible" on public.profiles;
create policy "profiles_select_visible" on public.profiles
for select using (
  user_id = auth.uid()
  or public.is_admin()
  or (
    public.is_public_dating_profile(user_id)
    and not public.has_block_between(auth.uid(), user_id)
  )
);

drop policy if exists "own_or_admin_select_user_locations" on public.user_locations;
create policy "own_or_admin_select_user_locations" on public.user_locations
for select using (
  user_id = auth.uid()
  or public.is_admin()
  or public.is_public_dating_profile(user_id)
);

drop policy if exists "media_select_visible" on public.media_assets;
create policy "media_select_visible" on public.media_assets
for select using (
  owner_id = auth.uid()
  or public.is_admin()
  or (
    status = 'approved'
    and deleted_at is null
    and public.is_public_dating_profile(owner_id)
  )
);

drop policy if exists "profile_photos_select_visible" on public.profile_photos;
create policy "profile_photos_select_visible" on public.profile_photos
for select using (
  user_id = auth.uid()
  or public.is_admin()
  or (
    status = 'approved'
    and deleted_at is null
    and public.is_public_dating_profile(user_id)
  )
);

create index if not exists profile_photos_public_primary_idx
  on public.profile_photos(user_id)
  where is_primary = true and status = 'approved' and deleted_at is null;

create index if not exists user_locations_public_resolved_idx
  on public.user_locations(user_id)
  where city is not null and country is not null and latitude is not null and longitude is not null;

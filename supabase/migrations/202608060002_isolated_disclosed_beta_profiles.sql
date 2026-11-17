-- Store disclosed beta presentation profiles outside the real account graph.
-- These rows have no auth user, no public profile row, and cannot own activity.

create table if not exists public.beta_synthetic_profiles (
  id uuid primary key default gen_random_uuid(),
  identity_key text not null unique,
  display_name text not null,
  birth_date date not null,
  gender text not null check (gender in ('female', 'male', 'non-binary')),
  city text not null,
  country text not null,
  latitude double precision,
  longitude double precision,
  region text not null default '',
  hometown text not null default '',
  bio text not null,
  about text not null,
  occupation text not null default '',
  education text not null default '',
  interests text[] not null default '{}',
  culture jsonb not null default '{}'::jsonb,
  dating jsonb not null default '{}'::jsonb,
  status text not null default 'available' check (status in ('available', 'paused')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (birth_date <= current_date - interval '18 years'),
  check (char_length(trim(display_name)) >= 2),
  check (char_length(trim(bio)) >= 12),
  check (char_length(trim(about)) >= 24),
  check (coalesce(array_length(interests, 1), 0) >= 3)
);

alter table public.beta_synthetic_profiles enable row level security;

drop policy if exists "beta_synthetic_profiles_admin_all" on public.beta_synthetic_profiles;
create policy "beta_synthetic_profiles_admin_all" on public.beta_synthetic_profiles
for all using (public.is_admin()) with check (public.is_admin());

drop trigger if exists touch_beta_synthetic_profiles_updated_at on public.beta_synthetic_profiles;
create trigger touch_beta_synthetic_profiles_updated_at
before update on public.beta_synthetic_profiles
for each row execute function public.touch_updated_at();

create or replace function public.get_beta_synthetic_pool_status()
returns table(
  enabled boolean,
  max_profiles integer,
  disclosure text,
  eligible_profiles bigint,
  eligible_female_profiles bigint,
  eligible_male_profiles bigint,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Admin access required' using errcode = '42501';
  end if;

  return query
  with eligible as (
    select beta.id, beta.gender
    from public.beta_synthetic_profiles beta
    where beta.status = 'available'
      and exists (
        select 1
        from public.synthetic_photo_pool photo
        where photo.identity_key = beta.identity_key
          and photo.image_slot between 0 and 3
          and photo.status = 'available'
          and photo.deleted_at is null
          and nullif(trim(photo.external_url), '') is not null
        group by photo.identity_key
        having count(*) = 4 and count(distinct photo.image_slot) = 4
      )
  )
  select
    settings.enabled,
    settings.max_profiles,
    settings.disclosure,
    count(eligible.id)::bigint,
    count(eligible.id) filter (where eligible.gender = 'female')::bigint,
    count(eligible.id) filter (where eligible.gender = 'male')::bigint,
    settings.updated_at
  from public.beta_synthetic_pool_settings settings
  left join eligible on true
  where settings.singleton = true
  group by settings.enabled, settings.max_profiles, settings.disclosure, settings.updated_at;
end;
$$;

create or replace function public.beta_synthetic_dating_profiles(
  requested_profile_id uuid default null,
  result_limit integer default 30
)
returns table(profile jsonb)
language sql
stable
security definer
set search_path = public
as $$
  with settings as (
    select enabled, least(max_profiles, greatest(1, coalesce(result_limit, max_profiles))) as row_limit, disclosure
    from public.beta_synthetic_pool_settings
    where singleton = true
  ), eligible as (
    select
      beta.*,
      photos.urls as photo_urls
    from public.beta_synthetic_profiles beta
    cross join settings
    cross join lateral (
      select jsonb_agg(photo.external_url order by photo.image_slot) as urls
      from public.synthetic_photo_pool photo
      where photo.identity_key = beta.identity_key
        and photo.image_slot between 0 and 3
        and photo.status = 'available'
        and photo.deleted_at is null
        and nullif(trim(photo.external_url), '') is not null
      having count(*) = 4 and count(distinct photo.image_slot) = 4
    ) photos
    where auth.uid() is not null
      and settings.enabled = true
      and beta.status = 'available'
      and photos.urls is not null
      and (requested_profile_id is null or beta.id = requested_profile_id)
    order by md5(auth.uid()::text || ':' || beta.id::text)
    limit (select row_limit from settings)
  )
  select jsonb_build_object(
    'id', eligible.id::text,
    'name', eligible.display_name,
    'age', extract(year from age(current_date, eligible.birth_date))::integer,
    'birthDate', '',
    'gender', eligible.gender,
    'location', concat_ws(', ', eligible.city, eligible.country),
    'latitude', case when eligible.latitude is null then null else round(eligible.latitude::numeric, 1)::double precision end,
    'longitude', case when eligible.longitude is null then null else round(eligible.longitude::numeric, 1)::double precision end,
    'region', eligible.region,
    'hometown', eligible.hometown,
    'bio', eligible.bio,
    'avatar', eligible.photo_urls ->> 0,
    'photos', eligible.photo_urls,
    'verified', false,
    'premium', false,
    'online', false,
    'lastActive', '',
    'interests', to_jsonb(eligible.interests),
    'distance', '',
    'compatibility', 0,
    'occupation', eligible.occupation,
    'education', eligible.education,
    'aboutMe', eligible.about,
    'zodiacSign', '',
    'personalityType', '',
    'profileVisibility', 'everyone',
    'role', 'member',
    'accountStatus', 'active',
    'isSynthetic', true,
    'syntheticDisclosure', settings.disclosure,
    'kurdishCulture', eligible.culture,
    'dating', eligible.dating
  ) as profile
  from eligible
  cross join settings;
$$;

revoke all on table public.beta_synthetic_profiles from public, anon, authenticated;
revoke all on function public.get_beta_synthetic_pool_status() from public, anon, authenticated;
grant execute on function public.get_beta_synthetic_pool_status() to authenticated;
revoke all on function public.beta_synthetic_dating_profiles(uuid, integer) from public, anon, authenticated;
grant execute on function public.beta_synthetic_dating_profiles(uuid, integer) to authenticated;

comment on table public.beta_synthetic_profiles is
  'Isolated presentation-only profiles for disclosed beta discovery. Rows cannot authenticate or own platform activity.';

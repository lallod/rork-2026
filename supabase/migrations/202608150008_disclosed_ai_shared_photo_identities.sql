-- Let many isolated presentation profiles reuse one coherent hosted image set.
-- The profile key remains unique while photo_identity_key points at one of the
-- small, shared AI image identities in synthetic_photo_pool.

alter table public.beta_synthetic_profiles
  add column if not exists photo_identity_key text;

update public.beta_synthetic_profiles
set photo_identity_key = identity_key
where photo_identity_key is null or trim(photo_identity_key) = '';

alter table public.beta_synthetic_profiles
  alter column photo_identity_key set not null;

alter table public.beta_synthetic_profiles
  drop constraint if exists beta_synthetic_profiles_photo_identity_key_check;

alter table public.beta_synthetic_profiles
  add constraint beta_synthetic_profiles_photo_identity_key_check
  check (photo_identity_key ~ '^[A-Za-z0-9][A-Za-z0-9_-]{2,79}$');

create index if not exists beta_synthetic_profiles_photo_identity_idx
  on public.beta_synthetic_profiles(status, gender, photo_identity_key);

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
        where photo.identity_key = beta.photo_identity_key
          and photo.presentation_gender = beta.gender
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
    select beta.*, photos.urls as photo_urls
    from public.beta_synthetic_profiles beta
    cross join settings
    cross join lateral (
      select jsonb_agg(photo.external_url order by photo.image_slot) as urls
      from public.synthetic_photo_pool photo
      where photo.identity_key = beta.photo_identity_key
        and photo.presentation_gender = beta.gender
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

revoke all on function public.get_beta_synthetic_pool_status() from public, anon, authenticated;
grant execute on function public.get_beta_synthetic_pool_status() to authenticated;
revoke all on function public.beta_synthetic_dating_profiles(uuid, integer) from public, anon, authenticated;
grant execute on function public.beta_synthetic_dating_profiles(uuid, integer) to authenticated;

comment on column public.beta_synthetic_profiles.photo_identity_key is
  'Shared hosted image identity. Multiple disclosed presentation profiles may reuse the same four images.';

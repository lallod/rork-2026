-- Disclosed, read-only synthetic dating inventory for the public beta.
-- This deliberately does not relax the real-user activity gates. Synthetic
-- profiles can be viewed and locally swiped, but cannot match, message, post,
-- review, notify, or count as real launch activity.

create table if not exists public.beta_synthetic_pool_settings (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false,
  max_profiles integer not null default 30 check (max_profiles between 1 and 100),
  disclosure text not null default 'AI-generated beta test profile. This is not a real person.',
  updated_by uuid references public.profiles(user_id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.beta_synthetic_pool_settings (singleton, enabled, max_profiles)
values (true, false, 30)
on conflict (singleton) do nothing;

alter table public.beta_synthetic_pool_settings enable row level security;

drop policy if exists "beta_synthetic_pool_settings_admin_select" on public.beta_synthetic_pool_settings;
create policy "beta_synthetic_pool_settings_admin_select" on public.beta_synthetic_pool_settings
for select using (public.is_admin());

drop policy if exists "beta_synthetic_pool_settings_admin_update" on public.beta_synthetic_pool_settings;
create policy "beta_synthetic_pool_settings_admin_update" on public.beta_synthetic_pool_settings
for update using (public.is_admin()) with check (public.is_admin());

drop trigger if exists touch_beta_synthetic_pool_settings_updated_at on public.beta_synthetic_pool_settings;
create trigger touch_beta_synthetic_pool_settings_updated_at
before update on public.beta_synthetic_pool_settings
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
  select
    settings.enabled,
    settings.max_profiles,
    settings.disclosure,
    count(profile.user_id)::bigint,
    count(profile.user_id) filter (where lower(profile.gender) = 'female')::bigint,
    count(profile.user_id) filter (where lower(profile.gender) = 'male')::bigint,
    settings.updated_at
  from public.beta_synthetic_pool_settings settings
  left join public.profiles profile
    on profile.is_synthetic_user = true
   and profile.deleted_at is null
   and profile.status in ('active', 'hidden')
   and profile.profile_completed_at is not null
   and coalesce(profile.completion_score, 0) >= 70
   and profile.birthday is not null
   and profile.birthday <= current_date - interval '18 years'
   and char_length(trim(coalesce(profile.display_name, ''))) >= 2
   and char_length(trim(coalesce(profile.bio, ''))) >= 12
   and char_length(trim(coalesce(profile.about, ''))) >= 24
   and coalesce(array_length(profile.interests, 1), 0) >= 3
   and exists (
     select 1
     from public.profile_photos photo
     where photo.user_id = profile.user_id
       and photo.status = 'approved'
       and photo.deleted_at is null
       and nullif(trim(photo.external_url), '') is not null
   )
  where settings.singleton = true
  group by settings.enabled, settings.max_profiles, settings.disclosure, settings.updated_at;
end;
$$;

create or replace function public.admin_set_beta_synthetic_pool(
  enabled_value boolean,
  max_profiles_value integer default null
)
returns table(
  enabled boolean,
  max_profiles integer,
  disclosure text,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  updated_settings public.beta_synthetic_pool_settings%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Admin access required' using errcode = '42501';
  end if;

  if max_profiles_value is not null and (max_profiles_value < 1 or max_profiles_value > 100) then
    raise exception 'Synthetic beta pool size must be between 1 and 100.' using errcode = '22023';
  end if;

  update public.beta_synthetic_pool_settings settings
  set
    enabled = coalesce(enabled_value, false),
    max_profiles = coalesce(max_profiles_value, settings.max_profiles),
    updated_by = auth.uid()
  where settings.singleton = true
  returning settings.* into updated_settings;

  insert into public.admin_actions (admin_id, action, target_type, metadata)
  values (
    auth.uid(),
    case when updated_settings.enabled then 'beta_synthetic_pool_enabled' else 'beta_synthetic_pool_disabled' end,
    'beta_synthetic_pool',
    jsonb_build_object(
      'enabled', updated_settings.enabled,
      'max_profiles', updated_settings.max_profiles,
      'disclosure', updated_settings.disclosure
    )
  );

  return query
  select
    updated_settings.enabled,
    updated_settings.max_profiles,
    updated_settings.disclosure,
    updated_settings.updated_at;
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
      p.*,
      location.city,
      location.country,
      case when location.latitude is null then null else round(location.latitude::numeric, 1)::double precision end as public_latitude,
      case when location.longitude is null then null else round(location.longitude::numeric, 1)::double precision end as public_longitude,
      culture.region,
      culture.hometown,
      culture.dialect,
      culture.tribe,
      culture.traditional_dance,
      culture.favorite_kurdish_music,
      culture.kurdish_values,
      culture.kurdish_heroes,
      culture.mother_tongue_level,
      culture.other_languages,
      culture.newroz_celebration,
      culture.diaspora_generation,
      culture.connection_to_homeland,
      dating.looking_for,
      dating.relationship_status,
      dating.height_cm,
      dating.height_label,
      dating.body_type,
      dating.smoking,
      dating.drinking,
      dating.religion,
      dating.religious_level,
      dating.wants_children,
      dating.family_oriented,
      dating.love_language,
      dating.dealbreakers,
      dating.ideal_date,
      dating.green_flags,
      photos.urls as photo_urls
    from public.profiles p
    cross join settings
    left join public.user_locations location on location.user_id = p.user_id
    left join public.kurdish_culture_info culture on culture.user_id = p.user_id
    left join public.dating_preferences dating on dating.user_id = p.user_id
    cross join lateral (
      select jsonb_agg(photo.external_url order by photo.is_primary desc, photo.sort_order, photo.created_at) as urls
      from public.profile_photos photo
      where photo.user_id = p.user_id
        and photo.status = 'approved'
        and photo.deleted_at is null
        and nullif(trim(photo.external_url), '') is not null
    ) photos
    where auth.uid() is not null
      and settings.enabled = true
      and p.user_id <> auth.uid()
      and p.is_synthetic_user = true
      and p.deleted_at is null
      and p.status in ('active', 'hidden')
      and p.profile_completed_at is not null
      and coalesce(p.completion_score, 0) >= 70
      and p.birthday is not null
      and p.birthday <= current_date - interval '18 years'
      and char_length(trim(coalesce(p.display_name, ''))) >= 2
      and char_length(trim(coalesce(p.gender, ''))) >= 1
      and char_length(trim(coalesce(p.bio, ''))) >= 12
      and char_length(trim(coalesce(p.about, ''))) >= 24
      and coalesce(array_length(p.interests, 1), 0) >= 3
      and photos.urls is not null
      and (requested_profile_id is null or p.user_id = requested_profile_id)
    order by md5(auth.uid()::text || ':' || p.user_id::text)
    limit (select row_limit from settings)
  )
  select jsonb_build_object(
    'id', eligible.user_id::text,
    'name', eligible.display_name,
    'age', extract(year from age(current_date, eligible.birthday))::integer,
    'birthDate', '',
    'gender', eligible.gender,
    'location', concat_ws(', ', nullif(trim(eligible.city), ''), nullif(trim(eligible.country), '')),
    'latitude', eligible.public_latitude,
    'longitude', eligible.public_longitude,
    'region', coalesce(eligible.region::text, ''),
    'hometown', coalesce(eligible.hometown, ''),
    'bio', eligible.bio,
    'avatar', eligible.photo_urls ->> 0,
    'photos', eligible.photo_urls,
    'verified', false,
    'premium', false,
    'online', false,
    'lastActive', '',
    'interests', to_jsonb(coalesce(eligible.interests, array[]::text[])),
    'distance', '',
    'compatibility', 0,
    'occupation', array_to_string(coalesce(eligible.occupation, array[]::text[]), ', '),
    'education', coalesce(eligible.education, ''),
    'aboutMe', coalesce(eligible.about, ''),
    'zodiacSign', coalesce(eligible.zodiac_sign, ''),
    'personalityType', coalesce(eligible.personality_type, ''),
    'profileVisibility', 'everyone',
    'role', 'member',
    'accountStatus', 'active',
    'isSynthetic', true,
    'syntheticDisclosure', settings.disclosure,
    'kurdishCulture', jsonb_build_object(
      'region', coalesce(eligible.region::text, ''),
      'hometown', coalesce(eligible.hometown, ''),
      'dialect', coalesce(eligible.dialect, ''),
      'tribe', coalesce(eligible.tribe, ''),
      'traditionalDance', to_jsonb(coalesce(eligible.traditional_dance, array[]::text[])),
      'favoriteKurdishFood', '[]'::jsonb,
      'favoriteKurdishMusic', to_jsonb(coalesce(eligible.favorite_kurdish_music, array[]::text[])),
      'kurdishValues', to_jsonb(coalesce(eligible.kurdish_values, array[]::text[])),
      'kurdishHeroes', to_jsonb(coalesce(eligible.kurdish_heroes, array[]::text[])),
      'motherTongueLevel', coalesce(eligible.mother_tongue_level, 'learning'),
      'otherLanguages', to_jsonb(coalesce(eligible.other_languages, array[]::text[])),
      'newrozCelebration', coalesce(eligible.newroz_celebration, ''),
      'diasporaGeneration', coalesce(eligible.diaspora_generation, ''),
      'connectionToHomeland', coalesce(eligible.connection_to_homeland, '')
    ),
    'dating', jsonb_build_object(
      'lookingFor', coalesce(eligible.looking_for, 'open'),
      'relationshipStatus', coalesce(eligible.relationship_status, 'single'),
      'height', case when eligible.height_cm is not null then eligible.height_cm::text || ' cm' else coalesce(eligible.height_label, '') end,
      'bodyType', coalesce(eligible.body_type, ''),
      'smoking', coalesce(eligible.smoking, 'never'),
      'drinking', coalesce(eligible.drinking, 'never'),
      'religion', coalesce(eligible.religion, ''),
      'religiousLevel', coalesce(eligible.religious_level, 'cultural'),
      'wantsChildren', coalesce(eligible.wants_children, 'maybe'),
      'familyOriented', coalesce(eligible.family_oriented, false),
      'loveLanguage', coalesce(eligible.love_language, ''),
      'dealbreakers', to_jsonb(coalesce(eligible.dealbreakers, array[]::text[])),
      'idealDate', coalesce(eligible.ideal_date, ''),
      'greenFlags', to_jsonb(coalesce(eligible.green_flags, array[]::text[])),
      'preferredMinAge', 18,
      'preferredMaxAge', 100,
      'preferredMaxDistanceKm', 10000,
      'genderPreferences', '[]'::jsonb,
      'regionPreferences', '[]'::jsonb
    )
  ) as profile
  from eligible
  cross join settings;
$$;

revoke all on table public.beta_synthetic_pool_settings from public, anon, authenticated;
grant select, update on table public.beta_synthetic_pool_settings to authenticated;

revoke all on function public.get_beta_synthetic_pool_status() from public, anon, authenticated;
grant execute on function public.get_beta_synthetic_pool_status() to authenticated;

revoke all on function public.admin_set_beta_synthetic_pool(boolean, integer) from public, anon, authenticated;
grant execute on function public.admin_set_beta_synthetic_pool(boolean, integer) to authenticated;

revoke all on function public.beta_synthetic_dating_profiles(uuid, integer) from public, anon, authenticated;
grant execute on function public.beta_synthetic_dating_profiles(uuid, integer) to authenticated;

comment on function public.beta_synthetic_dating_profiles(uuid, integer) is
  'Returns explicitly disclosed, read-only synthetic profiles for authenticated beta dating discovery. It does not grant any synthetic activity capability.';

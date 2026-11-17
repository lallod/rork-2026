-- Keep retired profile answers private and make the active interest catalogue
-- authoritative for completion, public profiles, and disclosed AI profiles.

create or replace function public.filter_active_profile_interests(candidate_values text[])
returns text[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(matched.label order by candidate.ordinality), '{}'::text[])
  from unnest(coalesce(candidate_values, '{}'::text[])) with ordinality as candidate(value, ordinality)
  cross join lateral (
    select option_row.label
    from public.profile_options option_row
    join public.profile_option_groups option_group
      on option_group.slug = option_row.group_slug
    where option_row.active = true
      and option_group.active = true
      and option_row.group_slug like 'interest_%'
      and (option_row.label = candidate.value or option_row.value = candidate.value)
    order by
      case when option_row.label = candidate.value then 0 else 1 end,
      option_row.sort_order,
      option_row.label
    limit 1
  ) matched;
$$;

create or replace function public.has_minimum_active_profile_interests(
  target_user_id uuid,
  minimum_count integer
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select coalesce(array_length(public.filter_active_profile_interests(profile.interests), 1), 0)
      >= greatest(coalesce(minimum_count, 0), 0)
    from public.profiles profile
    where profile.user_id = target_user_id
  ), false);
$$;

create or replace function public.profile_active_interests(target_user_ids uuid[])
returns table(
  user_id uuid,
  interests text[]
)
language sql
stable
security definer
set search_path = public
as $$
  select
    profile.user_id,
    public.filter_active_profile_interests(profile.interests) as interests
  from public.profiles profile
  where auth.uid() is not null
    and profile.user_id = any(coalesce(target_user_ids, array[]::uuid[]))
    and (
      profile.user_id = auth.uid()
      or public.can_view_public_profile(profile.user_id)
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
    from public.profiles profile
    where profile.user_id = target_user_id
      and public.is_real_active_profile(profile.user_id)
      and public.has_current_legal_consents(profile.user_id)
      and profile.profile_visibility = 'everyone'
      and char_length(trim(coalesce(profile.display_name, ''))) >= 2
      and profile.birthday is not null
      and profile.birthday <= (current_date - interval '18 years')
      and char_length(trim(coalesce(profile.gender, ''))) >= 1
      and char_length(trim(coalesce(profile.bio, ''))) >= 12
      and char_length(trim(coalesce(profile.about, ''))) >= 24
      and public.has_minimum_active_profile_interests(profile.user_id, 3)
      and public.has_resolved_public_location(profile.user_id)
      and public.has_approved_primary_profile_photo(profile.user_id)
  );
$$;

create or replace function public.public_profile_culture(target_user_ids uuid[])
returns table(
  user_id uuid,
  region public.kurdish_region,
  hometown text,
  dialect text,
  tribe text,
  traditional_dance text[],
  favorite_kurdish_food text[],
  favorite_kurdish_music text[],
  kurdish_values text[],
  kurdish_heroes text[],
  mother_tongue_level text,
  other_languages text[],
  diaspora_generation text,
  newroz_celebration text,
  connection_to_homeland text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    culture.user_id,
    culture.region,
    culture.hometown,
    culture.dialect,
    culture.tribe,
    culture.traditional_dance,
    array[]::text[] as favorite_kurdish_food,
    culture.favorite_kurdish_music,
    array[]::text[] as kurdish_values,
    culture.kurdish_heroes,
    culture.mother_tongue_level,
    culture.other_languages,
    culture.diaspora_generation,
    null::text as newroz_celebration,
    culture.connection_to_homeland
  from public.kurdish_culture_info culture
  where auth.uid() is not null
    and culture.user_id = any(coalesce(target_user_ids, array[]::uuid[]))
    and public.can_view_public_profile(culture.user_id);
$$;

create or replace function public.public_profile_dating(target_user_ids uuid[])
returns table(
  user_id uuid,
  relationship_intent text,
  looking_for text,
  relationship_status text,
  height_cm integer,
  height_label text,
  body_type text,
  smoking text,
  drinking text,
  religion text,
  religious_level text,
  wants_children text,
  family_oriented boolean,
  love_language text,
  dealbreakers text[],
  ideal_date text,
  green_flags text[]
)
language sql
stable
security definer
set search_path = public
as $$
  select
    dating.user_id,
    dating.relationship_intent,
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
    array[]::text[] as dealbreakers,
    dating.ideal_date,
    array[]::text[] as green_flags
  from public.dating_preferences dating
  where auth.uid() is not null
    and dating.user_id = any(coalesce(target_user_ids, array[]::uuid[]))
    and public.can_view_public_profile(dating.user_id);
$$;

create or replace function public.profile_completion_report(target_user_id uuid)
returns table (
  is_profile_complete boolean,
  can_appear_publicly boolean,
  completion_score integer,
  missing_required text[],
  missing_recommended text[]
)
language sql
stable
security definer
set search_path = public
as $$
  with profile_row as (
    select profile.*
    from public.profiles profile
    where profile.user_id = target_user_id
  ),
  location_row as (
    select location.*
    from public.user_locations location
    where location.user_id = target_user_id
  ),
  culture_row as (
    select culture.*
    from public.kurdish_culture_info culture
    where culture.user_id = target_user_id
  ),
  dating_row as (
    select dating.*
    from public.dating_preferences dating
    where dating.user_id = target_user_id
  ),
  required_checks as (
    select *
    from (values
      ('name', exists (select 1 from profile_row where char_length(trim(coalesce(display_name, ''))) >= 2)),
      ('valid_birthday_age_18_100', exists (select 1 from profile_row where birthday is not null and birthday <= (current_date - interval '18 years') and birthday >= (current_date - interval '100 years'))),
      ('gender', exists (select 1 from profile_row where char_length(trim(coalesce(gender, ''))) >= 1)),
      ('city_country', exists (select 1 from location_row where char_length(trim(coalesce(city, ''))) >= 2 and char_length(trim(coalesce(country, ''))) >= 2)),
      ('coordinates', exists (select 1 from location_row where latitude is not null and longitude is not null)),
      ('short_bio', exists (select 1 from profile_row where char_length(trim(coalesce(bio, ''))) >= 12)),
      ('about_me', exists (select 1 from profile_row where char_length(trim(coalesce(about, ''))) >= 24)),
      ('dating_intent', exists (select 1 from dating_row where char_length(trim(coalesce(looking_for, ''))) >= 1)),
      ('relationship_status', exists (select 1 from dating_row where char_length(trim(coalesce(relationship_status, ''))) >= 1)),
      ('profile_photo', public.has_approved_primary_profile_photo(target_user_id)),
      ('interests', public.has_minimum_active_profile_interests(target_user_id, 3))
    ) as checks(field_key, passed)
  ),
  recommended_checks as (
    select *
    from (values
      ('occupation', exists (select 1 from profile_row where exists (select 1 from unnest(occupation) item where char_length(trim(item)) >= 2))),
      ('education', exists (select 1 from profile_row where char_length(trim(coalesce(education, ''))) >= 2)),
      ('kurdish_region_origin', exists (select 1 from culture_row where char_length(trim(coalesce(region::text, ''))) >= 2)),
      ('kurdish_dialect', exists (select 1 from culture_row where coalesce(array_length(dialects, 1), 0) > 0 or char_length(trim(coalesce(dialect, ''))) >= 2)),
      ('ideal_date', exists (select 1 from dating_row where char_length(trim(coalesce(ideal_date, ''))) >= 12))
    ) as checks(field_key, passed)
  ),
  counts as (
    select
      (select count(*) from required_checks) as required_total,
      (select count(*) from required_checks where passed) as required_passed,
      (select count(*) from recommended_checks) as recommended_total,
      (select count(*) from recommended_checks where passed) as recommended_passed
  )
  select
    not exists (select 1 from required_checks where not passed) as is_profile_complete,
    public.is_public_dating_profile(target_user_id) as can_appear_publicly,
    least(100, greatest(0, round((((required_passed * 2) + recommended_passed)::numeric / nullif((required_total * 2) + recommended_total, 0)) * 100)::integer)) as completion_score,
    coalesce(array_agg(distinct required.field_key order by required.field_key) filter (where required.passed = false), '{}') as missing_required,
    coalesce(array_agg(distinct recommended.field_key order by recommended.field_key) filter (where recommended.passed = false), '{}') as missing_recommended
  from counts
  left join required_checks required on true
  left join recommended_checks recommended on true
  group by required_total, required_passed, recommended_total, recommended_passed;
$$;

with ranked_profiles as (
  select
    profile.id,
    row_number() over (order by profile.id) as profile_number
  from public.beta_synthetic_profiles profile
)
update public.beta_synthetic_profiles profile
set
  interests = case mod(ranked.profile_number - 1, 10)
    when 0 then array['Newroz', 'Kurdish language', 'Dolma / Yaprakh', 'Travel']::text[]
    when 1 then array['Kurdish pop', 'Govend / Halparke / Shayi', 'Coffee', 'Photography']::text[]
    when 2 then array['Kurdish history', 'Kurdish cinema', 'Reading', 'Movies & series']::text[]
    when 3 then array['Daf / tanbur / saz', 'Dengbêj & stran', 'Fitness', 'Football']::text[]
    when 4 then array['Kurdish poetry', 'Traditional clothing', 'Cooking', 'Technology']::text[]
    when 5 then array['Brinj û Fasolya', 'Kutilk / Kutilke', 'Hiking & nature', 'Travel']::text[]
    when 6 then array['Kubba / Kube', 'Kurdish biryani', 'Coffee', 'Cooking']::text[]
    when 7 then array['Delîlo', 'Şêxanî', 'Photography', 'Movies & series']::text[]
    when 8 then array['Çopî', 'Bablekan', 'Reading', 'Fitness']::text[]
    else array['Kelane', 'Kurdish pop', 'Technology', 'Football']::text[]
  end,
  culture = coalesce(profile.culture, '{}'::jsonb) || jsonb_build_object(
    'traditionalDance', jsonb_build_array('Govend / Halparke'),
    'favoriteKurdishFood', '[]'::jsonb,
    'favoriteKurdishMusic', jsonb_build_array('Kurdish pop', 'Traditional / folk'),
    'kurdishValues', '[]'::jsonb,
    'newrozCelebration', '',
    'connectionToHomeland', 'I visit sometimes'
  ),
  dating = coalesce(profile.dating, '{}'::jsonb) || jsonb_build_object(
    'dealbreakers', '[]'::jsonb,
    'greenFlags', '[]'::jsonb
  ),
  updated_at = now()
from ranked_profiles ranked
where profile.id = ranked.id;

alter function public.beta_synthetic_dating_profiles(uuid, integer)
  rename to beta_synthetic_dating_profiles_source_20260816;

revoke all on function public.beta_synthetic_dating_profiles_source_20260816(uuid, integer)
  from public, anon, authenticated;

create function public.beta_synthetic_dating_profiles(
  requested_profile_id uuid default null,
  result_limit integer default 30
)
returns table(profile jsonb)
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_set(
    jsonb_set(
      jsonb_set(
        jsonb_set(
          jsonb_set(
            jsonb_set(
              source.profile,
              '{interests}',
              to_jsonb(public.filter_active_profile_interests(
                array(select jsonb_array_elements_text(coalesce(source.profile -> 'interests', '[]'::jsonb)))
              )),
              true
            ),
            '{kurdishCulture,favoriteKurdishFood}',
            '[]'::jsonb,
            true
          ),
          '{kurdishCulture,kurdishValues}',
          '[]'::jsonb,
          true
        ),
        '{kurdishCulture,newrozCelebration}',
        '""'::jsonb,
        true
      ),
      '{dating,dealbreakers}',
      '[]'::jsonb,
      true
    ),
    '{dating,greenFlags}',
    '[]'::jsonb,
    true
  ) as profile
  from public.beta_synthetic_dating_profiles_source_20260816(requested_profile_id, result_limit) source;
$$;

revoke all on function public.filter_active_profile_interests(text[]) from public, anon, authenticated;
revoke all on function public.has_minimum_active_profile_interests(uuid, integer) from public, anon, authenticated;
revoke all on function public.profile_active_interests(uuid[]) from public, anon, authenticated;
revoke all on function public.public_profile_culture(uuid[]) from public, anon, authenticated;
revoke all on function public.public_profile_dating(uuid[]) from public, anon, authenticated;
revoke all on function public.profile_completion_report(uuid) from public, anon, authenticated;
revoke all on function public.beta_synthetic_dating_profiles(uuid, integer) from public, anon, authenticated;

grant execute on function public.profile_active_interests(uuid[]) to authenticated;
grant execute on function public.public_profile_culture(uuid[]) to authenticated;
grant execute on function public.public_profile_dating(uuid[]) to authenticated;
grant execute on function public.profile_completion_report(uuid) to authenticated;
grant execute on function public.beta_synthetic_dating_profiles(uuid, integer) to authenticated;

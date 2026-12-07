-- Retire green flags and dealbreakers from all active profile flows while
-- preserving historical answers and database columns.

update public.profile_option_groups
set active = false,
    description = 'Retired from member profiles; historical answers are preserved.',
    updated_at = now()
where slug in ('green_flags', 'dealbreakers');

update public.profile_options
set active = false,
    updated_at = now()
where group_slug in ('green_flags', 'dealbreakers');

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
    select p.*
    from public.profiles p
    where p.user_id = target_user_id
  ),
  location_row as (
    select ul.*
    from public.user_locations ul
    where ul.user_id = target_user_id
  ),
  culture_row as (
    select kc.*
    from public.kurdish_culture_info kc
    where kc.user_id = target_user_id
  ),
  dating_row as (
    select dp.*
    from public.dating_preferences dp
    where dp.user_id = target_user_id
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
      ('interests', exists (select 1 from profile_row where coalesce(array_length(interests, 1), 0) >= 3))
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
    coalesce(array_agg(distinct rc.field_key order by rc.field_key) filter (where rc.passed = false), '{}') as missing_required,
    coalesce(array_agg(distinct rec.field_key order by rec.field_key) filter (where rec.passed = false), '{}') as missing_recommended
  from counts
  left join required_checks rc on true
  left join recommended_checks rec on true
  group by required_total, required_passed, recommended_total, recommended_passed;
$$;

grant execute on function public.profile_completion_report(uuid) to authenticated;

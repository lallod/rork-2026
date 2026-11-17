with current_profiles as (
  select user_id, status, is_synthetic_user, is_internal_test_account
  from public.profiles
  where deleted_at is null
), latest_locations as (
  select distinct on (user_id)
    user_id,
    nullif(btrim(city), '') as city,
    nullif(btrim(country), '') as country
  from public.user_locations
  order by user_id, updated_at desc nulls last
), coverage as (
  select p.status, p.is_synthetic_user, p.is_internal_test_account,
    l.user_id is not null as has_location_row, l.city, l.country
  from current_profiles p
  left join latest_locations l on l.user_id = p.user_id
)
select jsonb_build_object(
  'total_profiles', count(*),
  'with_location_row', count(*) filter (where has_location_row),
  'without_location_row', count(*) filter (where not has_location_row),
  'with_country', count(*) filter (where country is not null),
  'with_city_and_country', count(*) filter (where city is not null and country is not null),
  'city_without_country', count(*) filter (where city is not null and country is null),
  'empty_location_row', count(*) filter (where has_location_row and city is null and country is null),
  'place_groups', coalesce((
    select jsonb_agg(to_jsonb(grouped))
    from (
      select city, country, count(*) as profiles
      from coverage where city is not null or country is not null
      group by city, country order by count(*) desc, country, city
    ) grouped
  ), '[]'::jsonb),
  'status_groups', coalesce((
    select jsonb_agg(to_jsonb(grouped))
    from (
      select status, is_synthetic_user, is_internal_test_account,
        count(*) as profiles,
        count(*) filter (where country is not null) as with_country
      from coverage
      group by status, is_synthetic_user, is_internal_test_account
      order by status, is_synthetic_user, is_internal_test_account
    ) grouped
  ), '[]'::jsonb)
) as location_coverage
from coverage;

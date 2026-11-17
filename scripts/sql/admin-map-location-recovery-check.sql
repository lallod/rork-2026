with missing_profiles as (
  select p.user_id, p.display_name, p.status,
         p.is_internal_test_account, p.onboarding_draft
  from public.profiles p
  where p.deleted_at is null
    and not exists (
      select 1 from public.user_locations l where l.user_id = p.user_id
    )
), sources as (
  select p.user_id, 'profile_draft' as source, p.onboarding_draft as data
  from missing_profiles p
  union all
  select p.user_id, 'account_metadata', u.raw_user_meta_data
  from missing_profiles p join auth.users u on u.id = p.user_id
  union all
  select p.user_id, 'onboarding_event', e.metadata
  from missing_profiles p join public.onboarding_events e on e.user_id = p.user_id
), containers as (
  select s.user_id, s.source, paths.path, s.data #> paths.path as data
  from sources s
  cross join (values
    (array[]::text[]), (array['fields']), (array['location']),
    (array['current_location']), (array['fields', 'location'])
  ) paths(path)
), candidates as (
  select c.user_id, c.source, c.path, pair.key, pair.value
  from containers c
  cross join lateral jsonb_each(
    case when jsonb_typeof(c.data) = 'object' then c.data else '{}'::jsonb end
  ) pair
  where pair.key in (
    'city', 'country', 'location', 'current_city', 'current_country',
    'currentCity', 'currentCountry', 'current_location',
    'residence_city', 'residence_country'
  )
  and jsonb_typeof(pair.value) = 'string'
  and nullif(btrim(pair.value #>> '{}'), '') is not null
)
select p.display_name, p.status, p.is_internal_test_account,
       u.raw_user_meta_data ->> 'qa_tester_id' as qa_tester_id,
       coalesce((
         select jsonb_agg(jsonb_build_object(
           'source', c.source, 'path', c.path, 'field', c.key, 'value', c.value
         )) from candidates c where c.user_id = p.user_id
       ), '[]'::jsonb) as saved_location_candidates,
       (select count(*) from public.onboarding_events e
        where e.user_id = p.user_id) as onboarding_event_count
from missing_profiles p
join auth.users u on u.id = p.user_id
order by p.is_internal_test_account, p.display_name;

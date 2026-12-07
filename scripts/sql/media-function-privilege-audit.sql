with media_functions as (
  select
    p.oid,
    p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as signature,
    p.prosecdef as security_definer,
    coalesce(p.proacl::text, '') as access_control_list
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and (
      p.proname like '%profile_photo%'
      or p.proname like '%media%'
      or p.proname in (
        'guard_feature_flag_release',
        'has_active_match_between',
        'profile_photo_access_level',
        'request_profile_photo_access',
        'respond_profile_photo_access',
        'revoke_profile_photo_access',
        'set_my_profile_photo_visibility'
      )
    )
)
select
  signature,
  security_definer,
  has_function_privilege('anon', oid, 'execute') as anon_can_execute,
  has_function_privilege('authenticated', oid, 'execute') as authenticated_can_execute,
  has_function_privilege('service_role', oid, 'execute') as service_role_can_execute,
  access_control_list
from media_functions
order by signature;

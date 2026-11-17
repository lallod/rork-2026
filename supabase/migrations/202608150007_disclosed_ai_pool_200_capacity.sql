-- Scale the isolated, disclosed AI presentation pool to 200 profiles without
-- granting synthetic accounts any authentication or activity capability.

alter table public.beta_synthetic_pool_settings
  drop constraint if exists beta_synthetic_pool_settings_max_profiles_check;

alter table public.beta_synthetic_pool_settings
  add constraint beta_synthetic_pool_settings_max_profiles_check
  check (max_profiles between 1 and 200);

update public.beta_synthetic_pool_settings
set disclosure = 'AI-generated test profile. This is not a real person and cannot match or message.',
    updated_at = now()
where singleton = true;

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

  if max_profiles_value is not null and (max_profiles_value < 1 or max_profiles_value > 200) then
    raise exception 'Disclosed AI pool size must be between 1 and 200.' using errcode = '22023';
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
      'disclosure', updated_settings.disclosure,
      'presentation_only', true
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

revoke all on function public.admin_set_beta_synthetic_pool(boolean, integer) from public, anon, authenticated;
grant execute on function public.admin_set_beta_synthetic_pool(boolean, integer) to authenticated;

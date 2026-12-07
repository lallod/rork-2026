create table if not exists public.release_settings (
  environment text primary key default 'production' check (environment = 'production'),
  release_stage text not null default 'draft' check (release_stage in ('draft', 'internal', 'candidate', 'production')),
  legal_entity_name text,
  legal_country text,
  support_email text,
  public_origin text,
  primary_locale text not null default 'en-US' check (primary_locale = 'en-US'),
  public_locales text[] not null default array['en-US']::text[] check (public_locales = array['en-US']::text[]),
  app_version text not null default '1.0.0',
  ios_bundle_id text not null default 'com.kurdlove.app',
  ios_build_number text,
  ios_build_id text,
  android_package_name text not null default 'com.kurdlove.app',
  android_version_code integer,
  android_build_id text,
  release_commit_sha text,
  notes text not null default '',
  updated_by uuid references public.profiles(user_id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (support_email is null or support_email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  check (public_origin is null or public_origin ~ '^https://[A-Za-z0-9.-]+(:[0-9]+)?$'),
  check (app_version ~ '^[0-9]+\.[0-9]+\.[0-9]+([+-][A-Za-z0-9.-]+)?$'),
  check (ios_bundle_id ~ '^[A-Za-z0-9]+([.-][A-Za-z0-9]+)+$'),
  check (android_package_name ~ '^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$'),
  check (android_version_code is null or android_version_code > 0),
  check (release_commit_sha is null or release_commit_sha ~ '^[0-9a-f]{7,40}$')
);

alter table public.release_settings enable row level security;

drop policy if exists "release_settings_admin_read" on public.release_settings;
create policy "release_settings_admin_read" on public.release_settings
for select using (public.is_admin());

revoke all on table public.release_settings from public, anon, authenticated;
grant select on table public.release_settings to authenticated;
grant all on table public.release_settings to service_role;

drop trigger if exists touch_release_settings_updated_at on public.release_settings;
create trigger touch_release_settings_updated_at
before update on public.release_settings
for each row execute function public.touch_updated_at();

insert into public.release_settings (
  environment,
  release_stage,
  primary_locale,
  public_locales,
  app_version,
  ios_bundle_id,
  android_package_name
)
values (
  'production',
  'draft',
  'en-US',
  array['en-US']::text[],
  '1.0.0',
  'com.kurdlove.app',
  'com.kurdlove.app'
)
on conflict (environment) do nothing;

create or replace function public.admin_update_release_settings(payload jsonb)
returns public.release_settings
language plpgsql
security definer
set search_path = public
as $$
declare
  current_row public.release_settings;
  next_row public.release_settings;
  allowed_fields constant text[] := array[
    'release_stage',
    'legal_entity_name',
    'legal_country',
    'support_email',
    'public_origin',
    'app_version',
    'ios_bundle_id',
    'ios_build_number',
    'ios_build_id',
    'android_package_name',
    'android_version_code',
    'android_build_id',
    'release_commit_sha',
    'notes'
  ];
  unknown_fields text[];
  missing_candidate_fields text[] := '{}';
  open_critical_tasks integer := 0;
begin
  if public.current_user_role() <> 'super_admin'::public.user_role then
    raise exception 'Only an active real super admin can update release settings.' using errcode = '42501';
  end if;

  if payload is null or jsonb_typeof(payload) <> 'object' then
    raise exception 'Release settings payload must be a JSON object.' using errcode = '22023';
  end if;

  select coalesce(array_agg(key), '{}')
  into unknown_fields
  from jsonb_object_keys(payload) key
  where not (key = any(allowed_fields));

  if cardinality(unknown_fields) > 0 then
    raise exception 'Unsupported release setting fields: %', array_to_string(unknown_fields, ', ') using errcode = '22023';
  end if;

  select * into current_row
  from public.release_settings
  where environment = 'production'
  for update;

  if not found then
    raise exception 'Production release settings row is missing.';
  end if;

  next_row := current_row;
  next_row.release_stage := coalesce(nullif(trim(payload->>'release_stage'), ''), current_row.release_stage);
  next_row.legal_entity_name := case when payload ? 'legal_entity_name' then nullif(trim(payload->>'legal_entity_name'), '') else current_row.legal_entity_name end;
  next_row.legal_country := case when payload ? 'legal_country' then nullif(trim(payload->>'legal_country'), '') else current_row.legal_country end;
  next_row.support_email := case when payload ? 'support_email' then lower(nullif(trim(payload->>'support_email'), '')) else current_row.support_email end;
  next_row.public_origin := case when payload ? 'public_origin' then rtrim(nullif(trim(payload->>'public_origin'), ''), '/') else current_row.public_origin end;
  next_row.app_version := case when payload ? 'app_version' then nullif(trim(payload->>'app_version'), '') else current_row.app_version end;
  next_row.ios_bundle_id := case when payload ? 'ios_bundle_id' then nullif(trim(payload->>'ios_bundle_id'), '') else current_row.ios_bundle_id end;
  next_row.ios_build_number := case when payload ? 'ios_build_number' then nullif(trim(payload->>'ios_build_number'), '') else current_row.ios_build_number end;
  next_row.ios_build_id := case when payload ? 'ios_build_id' then nullif(trim(payload->>'ios_build_id'), '') else current_row.ios_build_id end;
  next_row.android_package_name := case when payload ? 'android_package_name' then nullif(trim(payload->>'android_package_name'), '') else current_row.android_package_name end;
  next_row.android_version_code := case
    when payload ? 'android_version_code' and nullif(trim(payload->>'android_version_code'), '') is null then null
    when payload ? 'android_version_code' then (payload->>'android_version_code')::integer
    else current_row.android_version_code
  end;
  next_row.android_build_id := case when payload ? 'android_build_id' then nullif(trim(payload->>'android_build_id'), '') else current_row.android_build_id end;
  next_row.release_commit_sha := case when payload ? 'release_commit_sha' then lower(nullif(trim(payload->>'release_commit_sha'), '')) else current_row.release_commit_sha end;
  next_row.notes := case when payload ? 'notes' then coalesce(trim(payload->>'notes'), '') else current_row.notes end;

  if next_row.release_stage not in ('draft', 'internal', 'candidate', 'production') then
    raise exception 'Unsupported release stage.' using errcode = '22023';
  end if;

  if next_row.release_stage in ('candidate', 'production') then
    if next_row.legal_entity_name is null then missing_candidate_fields := array_append(missing_candidate_fields, 'legal_entity_name'); end if;
    if next_row.legal_country is null then missing_candidate_fields := array_append(missing_candidate_fields, 'legal_country'); end if;
    if next_row.support_email is null then missing_candidate_fields := array_append(missing_candidate_fields, 'support_email'); end if;
    if next_row.public_origin is null then missing_candidate_fields := array_append(missing_candidate_fields, 'public_origin'); end if;
    if next_row.ios_build_number is null then missing_candidate_fields := array_append(missing_candidate_fields, 'ios_build_number'); end if;
    if next_row.ios_build_id is null then missing_candidate_fields := array_append(missing_candidate_fields, 'ios_build_id'); end if;
    if next_row.android_version_code is null then missing_candidate_fields := array_append(missing_candidate_fields, 'android_version_code'); end if;
    if next_row.android_build_id is null then missing_candidate_fields := array_append(missing_candidate_fields, 'android_build_id'); end if;
    if next_row.release_commit_sha is null then missing_candidate_fields := array_append(missing_candidate_fields, 'release_commit_sha'); end if;

    if cardinality(missing_candidate_fields) > 0 then
      raise exception 'Candidate release settings are incomplete: %', array_to_string(missing_candidate_fields, ', ') using errcode = '23514';
    end if;
  end if;

  if next_row.release_stage = 'production' then
    select count(*)::integer
    into open_critical_tasks
    from public.admin_launch_tasks
    where priority = 'critical'
      and status not in ('done', 'not_applicable');

    if open_critical_tasks > 0 then
      raise exception 'Production stage is blocked by % open critical launch task(s).', open_critical_tasks using errcode = '23514';
    end if;
  end if;

  update public.release_settings
  set release_stage = next_row.release_stage,
      legal_entity_name = next_row.legal_entity_name,
      legal_country = next_row.legal_country,
      support_email = next_row.support_email,
      public_origin = next_row.public_origin,
      app_version = next_row.app_version,
      ios_bundle_id = next_row.ios_bundle_id,
      ios_build_number = next_row.ios_build_number,
      ios_build_id = next_row.ios_build_id,
      android_package_name = next_row.android_package_name,
      android_version_code = next_row.android_version_code,
      android_build_id = next_row.android_build_id,
      release_commit_sha = next_row.release_commit_sha,
      notes = next_row.notes,
      updated_by = auth.uid()
  where environment = 'production'
  returning * into next_row;

  insert into public.admin_actions (admin_id, action, target_type, target_id, metadata)
  values (
    auth.uid(),
    'release_settings_updated',
    'release_settings',
    null,
    jsonb_build_object(
      'environment', 'production',
      'release_stage', next_row.release_stage,
      'changed_fields', (select jsonb_agg(key order by key) from jsonb_object_keys(payload) key),
      'candidate_fields_complete', cardinality(missing_candidate_fields) = 0
    )
  );

  return next_row;
end;
$$;

revoke all on function public.admin_update_release_settings(jsonb) from public, anon;
grant execute on function public.admin_update_release_settings(jsonb) to authenticated, service_role;

comment on table public.release_settings is 'Admin-owned production identity, public origin, locale boundary, and immutable build references.';
comment on function public.admin_update_release_settings(jsonb) is 'Super-admin release settings mutation with validation and audit metadata.';

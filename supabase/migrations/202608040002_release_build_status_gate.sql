alter table public.release_settings
  add column if not exists ios_build_status text not null default 'not_started',
  add column if not exists android_build_status text not null default 'not_started';

alter table public.release_settings
  drop constraint if exists release_settings_ios_build_status_check,
  drop constraint if exists release_settings_android_build_status_check;

alter table public.release_settings
  add constraint release_settings_ios_build_status_check
    check (ios_build_status in ('not_started', 'queued', 'in_progress', 'finished', 'failed', 'canceled', 'expired')),
  add constraint release_settings_android_build_status_check
    check (android_build_status in ('not_started', 'queued', 'in_progress', 'finished', 'failed', 'canceled', 'expired'));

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
    'ios_build_status',
    'android_package_name',
    'android_version_code',
    'android_build_id',
    'android_build_status',
    'release_commit_sha',
    'notes'
  ];
  allowed_build_statuses constant text[] := array[
    'not_started', 'queued', 'in_progress', 'finished', 'failed', 'canceled', 'expired'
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
  next_row.ios_build_status := case when payload ? 'ios_build_status' then nullif(trim(payload->>'ios_build_status'), '') else current_row.ios_build_status end;
  next_row.android_package_name := case when payload ? 'android_package_name' then nullif(trim(payload->>'android_package_name'), '') else current_row.android_package_name end;
  next_row.android_version_code := case
    when payload ? 'android_version_code' and nullif(trim(payload->>'android_version_code'), '') is null then null
    when payload ? 'android_version_code' then (payload->>'android_version_code')::integer
    else current_row.android_version_code
  end;
  next_row.android_build_id := case when payload ? 'android_build_id' then nullif(trim(payload->>'android_build_id'), '') else current_row.android_build_id end;
  next_row.android_build_status := case when payload ? 'android_build_status' then nullif(trim(payload->>'android_build_status'), '') else current_row.android_build_status end;
  next_row.release_commit_sha := case when payload ? 'release_commit_sha' then lower(nullif(trim(payload->>'release_commit_sha'), '')) else current_row.release_commit_sha end;
  next_row.notes := case when payload ? 'notes' then coalesce(trim(payload->>'notes'), '') else current_row.notes end;

  if next_row.release_stage not in ('draft', 'internal', 'candidate', 'production') then
    raise exception 'Unsupported release stage.' using errcode = '22023';
  end if;
  if next_row.ios_build_status is null
    or next_row.android_build_status is null
    or not (next_row.ios_build_status = any(allowed_build_statuses))
    or not (next_row.android_build_status = any(allowed_build_statuses)) then
    raise exception 'Unsupported native build status.' using errcode = '22023';
  end if;

  if payload ? 'ios_build_id'
    and next_row.ios_build_id is distinct from current_row.ios_build_id
    and not (payload ? 'ios_build_status') then
    raise exception 'iOS build status must accompany a changed iOS build ID.' using errcode = '22023';
  end if;
  if payload ? 'android_build_id'
    and next_row.android_build_id is distinct from current_row.android_build_id
    and not (payload ? 'android_build_status') then
    raise exception 'Android build status must accompany a changed Android build ID.' using errcode = '22023';
  end if;
  if next_row.ios_build_status <> 'not_started' and next_row.ios_build_id is null then
    raise exception 'iOS build ID is required after an iOS build has started.' using errcode = '23514';
  end if;
  if next_row.android_build_status <> 'not_started' and next_row.android_build_id is null then
    raise exception 'Android build ID is required after an Android build has started.' using errcode = '23514';
  end if;

  if next_row.release_stage in ('candidate', 'production') then
    if next_row.legal_entity_name is null then missing_candidate_fields := array_append(missing_candidate_fields, 'legal_entity_name'); end if;
    if next_row.legal_country is null then missing_candidate_fields := array_append(missing_candidate_fields, 'legal_country'); end if;
    if next_row.support_email is null then missing_candidate_fields := array_append(missing_candidate_fields, 'support_email'); end if;
    if next_row.public_origin is null then missing_candidate_fields := array_append(missing_candidate_fields, 'public_origin'); end if;
    if next_row.ios_build_number is null then missing_candidate_fields := array_append(missing_candidate_fields, 'ios_build_number'); end if;
    if next_row.ios_build_id is null then missing_candidate_fields := array_append(missing_candidate_fields, 'ios_build_id'); end if;
    if next_row.ios_build_status <> 'finished' then missing_candidate_fields := array_append(missing_candidate_fields, 'ios_build_status_finished'); end if;
    if next_row.android_version_code is null then missing_candidate_fields := array_append(missing_candidate_fields, 'android_version_code'); end if;
    if next_row.android_build_id is null then missing_candidate_fields := array_append(missing_candidate_fields, 'android_build_id'); end if;
    if next_row.android_build_status <> 'finished' then missing_candidate_fields := array_append(missing_candidate_fields, 'android_build_status_finished'); end if;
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
      ios_build_status = next_row.ios_build_status,
      android_package_name = next_row.android_package_name,
      android_version_code = next_row.android_version_code,
      android_build_id = next_row.android_build_id,
      android_build_status = next_row.android_build_status,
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
      'ios_build_status', next_row.ios_build_status,
      'android_build_status', next_row.android_build_status,
      'changed_fields', (select jsonb_agg(key order by key) from jsonb_object_keys(payload) key),
      'candidate_fields_complete', cardinality(missing_candidate_fields) = 0
    )
  );

  return next_row;
end;
$$;

revoke all on function public.admin_update_release_settings(jsonb) from public, anon;
grant execute on function public.admin_update_release_settings(jsonb) to authenticated, service_role;

comment on column public.release_settings.ios_build_status is 'Operator-verified EAS/App Store lifecycle state; candidate requires finished.';
comment on column public.release_settings.android_build_status is 'Operator-verified EAS/Play lifecycle state; candidate requires finished.';

-- Audited batch controls for isolated, disclosed presentation profiles.
-- These controls never create Auth users or move data into the real user graph.

alter table public.beta_synthetic_profiles
  add column if not exists batch_key text;

update public.beta_synthetic_profiles
set batch_key = case
  when identity_key like 'B50-%' then 'BASHUR_50'
  else 'LEGACY_PRESENTATION'
end
where batch_key is null or trim(batch_key) = '';

alter table public.beta_synthetic_profiles
  alter column batch_key set default 'LEGACY_PRESENTATION',
  alter column batch_key set not null;

alter table public.beta_synthetic_profiles
  drop constraint if exists beta_synthetic_profiles_batch_key_check;

alter table public.beta_synthetic_profiles
  add constraint beta_synthetic_profiles_batch_key_check
  check (batch_key ~ '^[A-Z0-9][A-Z0-9_-]{2,79}$');

create index if not exists beta_synthetic_profiles_batch_status_idx
  on public.beta_synthetic_profiles(batch_key, status, gender);

create or replace function public.admin_get_beta_synthetic_batch_status()
returns table(
  batch_key text,
  profile_total bigint,
  available_profiles bigint,
  paused_profiles bigint,
  female_profiles bigint,
  male_profiles bigint,
  complete_photo_profiles bigint,
  available_activities bigint,
  public_activities bigint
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
  with batches as (
    select
      profile.batch_key,
      count(*)::bigint as profile_total,
      count(*) filter (where profile.status = 'available')::bigint as available_profiles,
      count(*) filter (where profile.status = 'paused')::bigint as paused_profiles,
      count(*) filter (where profile.gender = 'female')::bigint as female_profiles,
      count(*) filter (where profile.gender = 'male')::bigint as male_profiles,
      count(*) filter (where exists (
        select 1
        from public.synthetic_photo_pool photo
        where photo.identity_key = profile.photo_identity_key
          and photo.presentation_gender = profile.gender
          and photo.image_slot between 0 and 3
          and photo.status = 'available'
          and photo.deleted_at is null
          and nullif(trim(photo.external_url), '') is not null
        group by photo.identity_key
        having count(*) = 4 and count(distinct photo.image_slot) = 4
      ))::bigint as complete_photo_profiles
    from public.beta_synthetic_profiles profile
    group by profile.batch_key
  )
  select
    batch.batch_key,
    batch.profile_total,
    batch.available_profiles,
    batch.paused_profiles,
    batch.female_profiles,
    batch.male_profiles,
    batch.complete_photo_profiles,
    (
      select count(*)::bigint
      from public.beta_synthetic_activities activity
      join public.beta_synthetic_profiles actor on actor.id = activity.actor_profile_id
      where actor.batch_key = batch.batch_key and activity.status = 'available'
    ) as available_activities,
    (
      select count(*)::bigint
      from public.beta_synthetic_activities activity
      join public.beta_synthetic_profiles actor on actor.id = activity.actor_profile_id
      where actor.batch_key = batch.batch_key
        and activity.status = 'available'
        and activity.visible_to_users = true
    ) as public_activities
  from batches batch
  order by batch.batch_key;
end;
$$;

create or replace function public.admin_set_beta_synthetic_batch_status(
  batch_key_value text,
  status_value text
)
returns table(
  batch_key text,
  profile_total bigint,
  available_profiles bigint,
  paused_profiles bigint,
  female_profiles bigint,
  male_profiles bigint,
  complete_photo_profiles bigint,
  available_activities bigint,
  public_activities bigint
)
language plpgsql
security definer
set search_path = public
as $$
declare
  normalized_batch_key text := upper(trim(coalesce(batch_key_value, '')));
  normalized_status text := lower(trim(coalesce(status_value, '')));
  batch_profile_count integer;
  available_outside_batch integer;
  configured_limit integer;
  changed_profile_count integer;
  changed_activity_count integer;
begin
  if not public.is_admin() then
    raise exception 'Admin access required' using errcode = '42501';
  end if;

  if normalized_batch_key !~ '^[A-Z0-9][A-Z0-9_-]{2,79}$' then
    raise exception 'Invalid presentation batch key.' using errcode = '22023';
  end if;

  if normalized_status not in ('available', 'paused') then
    raise exception 'Batch status must be available or paused.' using errcode = '22023';
  end if;

  select count(*)::integer
  into batch_profile_count
  from public.beta_synthetic_profiles profile
  where profile.batch_key = normalized_batch_key;

  if batch_profile_count = 0 then
    raise exception 'Presentation batch was not found.' using errcode = 'P0002';
  end if;

  if normalized_status = 'available' then
    select count(*)::integer
    into available_outside_batch
    from public.beta_synthetic_profiles profile
    where profile.status = 'available' and profile.batch_key <> normalized_batch_key;

    select settings.max_profiles
    into configured_limit
    from public.beta_synthetic_pool_settings settings
    where settings.singleton = true;

    if available_outside_batch + batch_profile_count > configured_limit then
      raise exception 'Activating this batch would exceed the configured profile limit (%). Pause another batch first.', configured_limit
        using errcode = '23514';
    end if;
  end if;

  update public.beta_synthetic_profiles profile
  set status = normalized_status,
      updated_at = now()
  where profile.batch_key = normalized_batch_key
    and profile.status <> normalized_status;
  get diagnostics changed_profile_count = row_count;

  update public.beta_synthetic_activities activity
  set status = normalized_status,
      updated_at = now()
  where activity.actor_profile_id in (
    select profile.id
    from public.beta_synthetic_profiles profile
    where profile.batch_key = normalized_batch_key
  )
    and activity.status <> normalized_status;
  get diagnostics changed_activity_count = row_count;

  insert into public.admin_actions (admin_id, action, target_type, metadata)
  values (
    auth.uid(),
    case when normalized_status = 'available'
      then 'activate_disclosed_ai_batch'
      else 'pause_disclosed_ai_batch'
    end,
    'beta_synthetic_profile_batch',
    jsonb_build_object(
      'batch_key', normalized_batch_key,
      'status', normalized_status,
      'profiles_changed', changed_profile_count,
      'activities_changed', changed_activity_count,
      'presentation_only', true
    )
  );

  return query
  select status.*
  from public.admin_get_beta_synthetic_batch_status() status
  where status.batch_key = normalized_batch_key;
end;
$$;

revoke all on function public.admin_get_beta_synthetic_batch_status() from public, anon, authenticated;
grant execute on function public.admin_get_beta_synthetic_batch_status() to authenticated;
revoke all on function public.admin_set_beta_synthetic_batch_status(text, text) from public, anon, authenticated;
grant execute on function public.admin_set_beta_synthetic_batch_status(text, text) to authenticated;

comment on function public.admin_set_beta_synthetic_batch_status(text, text) is
  'Audited pause/activate control for isolated disclosed presentation-profile batches.';

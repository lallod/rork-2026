-- Disclosed AI activity is stored outside the real account/activity graph.
-- Public projections are read-only and always include an AI/test disclosure.

create table if not exists public.beta_synthetic_activity_settings (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false,
  disclosure text not null default 'AI-generated test activity. This content was not created by a real person.',
  max_items_per_surface integer not null default 100 check (max_items_per_surface between 1 and 500),
  updated_by uuid references public.profiles(user_id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.beta_synthetic_activity_settings (singleton)
values (true)
on conflict (singleton) do nothing;

create table if not exists public.beta_synthetic_activities (
  id uuid primary key default gen_random_uuid(),
  seed_key text not null unique,
  actor_profile_id uuid not null references public.beta_synthetic_profiles(id) on delete cascade,
  activity_type text not null check (activity_type in (
    'post', 'post_comment', 'post_reaction', 'story', 'story_reaction',
    'question', 'answer', 'answer_reaction', 'event', 'event_rsvp',
    'service', 'service_contact', 'service_review', 'follow',
    'dating_swipe', 'dating_match', 'dating_message'
  )),
  parent_activity_id uuid references public.beta_synthetic_activities(id) on delete cascade,
  subject_profile_id uuid references public.beta_synthetic_profiles(id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  visible_to_users boolean not null default false,
  status text not null default 'available' check (status in ('available', 'paused')),
  occurred_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (char_length(trim(seed_key)) between 3 and 120),
  check (jsonb_typeof(payload) = 'object')
);

create index if not exists beta_synthetic_activities_public_idx
  on public.beta_synthetic_activities(activity_type, status, visible_to_users, occurred_at desc);

create index if not exists beta_synthetic_activities_parent_idx
  on public.beta_synthetic_activities(parent_activity_id, activity_type, occurred_at);

create index if not exists beta_synthetic_activities_actor_idx
  on public.beta_synthetic_activities(actor_profile_id, activity_type, occurred_at desc);

alter table public.beta_synthetic_activity_settings enable row level security;
alter table public.beta_synthetic_activities enable row level security;

drop policy if exists "beta_synthetic_activity_settings_admin_all" on public.beta_synthetic_activity_settings;
create policy "beta_synthetic_activity_settings_admin_all" on public.beta_synthetic_activity_settings
for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "beta_synthetic_activities_admin_all" on public.beta_synthetic_activities;
create policy "beta_synthetic_activities_admin_all" on public.beta_synthetic_activities
for all using (public.is_admin()) with check (public.is_admin());

create or replace function public.beta_synthetic_public_activities(
  activity_type_value text default null,
  parent_activity_id_value uuid default null,
  activity_id_value uuid default null,
  result_limit integer default 100
)
returns table(activity jsonb)
language sql
stable
security definer
set search_path = public
as $$
  with settings as (
    select disclosure, least(max_items_per_surface, greatest(1, coalesce(result_limit, max_items_per_surface))) as row_limit
    from public.beta_synthetic_activity_settings
    where singleton = true and enabled = true and auth.uid() is not null
  ), visible as (
    select item.*, actor.display_name, actor.photo_identity_key, actor.gender, actor.city, actor.country,
           photo.external_url as actor_avatar
    from public.beta_synthetic_activities item
    join public.beta_synthetic_profiles actor on actor.id = item.actor_profile_id and actor.status = 'available'
    cross join settings
    left join lateral (
      select pool.external_url
      from public.synthetic_photo_pool pool
      where pool.identity_key = actor.photo_identity_key
        and pool.presentation_gender = actor.gender
        and pool.image_slot = 0
        and pool.status = 'available'
        and pool.deleted_at is null
      limit 1
    ) photo on true
    where item.status = 'available'
      and item.visible_to_users = true
      and item.activity_type in ('post', 'post_comment', 'story', 'question', 'answer', 'event', 'service', 'service_review')
      and (activity_type_value is null or item.activity_type = activity_type_value)
      and (parent_activity_id_value is null or item.parent_activity_id = parent_activity_id_value)
      and (activity_id_value is null or item.id = activity_id_value)
    order by item.occurred_at desc, item.id
    limit (select row_limit from settings)
  )
  select
    visible.payload || jsonb_build_object(
      'id', 'ai:' || visible.id::text,
      'parentId', case when visible.parent_activity_id is null then null else 'ai:' || visible.parent_activity_id::text end,
      'activityType', visible.activity_type,
      'occurredAt', visible.occurred_at,
      'isSynthetic', true,
      'syntheticDisclosure', settings.disclosure,
      'actor', jsonb_build_object(
        'id', visible.actor_profile_id::text,
        'name', visible.display_name,
        'avatar', coalesce(visible.actor_avatar, ''),
        'gender', visible.gender,
        'city', visible.city,
        'country', visible.country,
        'isSynthetic', true,
        'syntheticDisclosure', settings.disclosure
      )
    ) as activity
  from visible
  cross join settings;
$$;

create or replace function public.admin_get_beta_synthetic_activity_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  result jsonb;
begin
  if not public.is_admin() then
    raise exception 'Admin access required' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'enabled', settings.enabled,
    'disclosure', settings.disclosure,
    'maxItemsPerSurface', settings.max_items_per_surface,
    'total', count(activity.id),
    'publicTotal', count(activity.id) filter (where activity.visible_to_users),
    'privateQaTotal', count(activity.id) filter (where not activity.visible_to_users),
    'byType', coalesce((
      select jsonb_object_agg(grouped.activity_type, grouped.item_count order by grouped.activity_type)
      from (
        select item.activity_type, count(*)::integer as item_count
        from public.beta_synthetic_activities item
        where item.status = 'available'
        group by item.activity_type
      ) grouped
    ), '{}'::jsonb),
    'updatedAt', settings.updated_at
  )
  into result
  from public.beta_synthetic_activity_settings settings
  left join public.beta_synthetic_activities activity on activity.status = 'available'
  where settings.singleton = true
  group by settings.enabled, settings.disclosure, settings.max_items_per_surface, settings.updated_at;

  return coalesce(result, '{}'::jsonb);
end;
$$;

create or replace function public.admin_set_beta_synthetic_activity(
  enabled_value boolean,
  max_items_per_surface_value integer default 100
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Admin access required' using errcode = '42501';
  end if;

  update public.beta_synthetic_activity_settings
  set enabled = enabled_value,
      max_items_per_surface = least(500, greatest(1, coalesce(max_items_per_surface_value, 100))),
      updated_by = auth.uid(),
      updated_at = now()
  where singleton = true;

  insert into public.admin_actions (admin_id, action, target_type, metadata)
  values (
    auth.uid(),
    case when enabled_value then 'enable_disclosed_ai_activity' else 'disable_disclosed_ai_activity' end,
    'beta_synthetic_activity',
    jsonb_build_object('enabled', enabled_value, 'max_items_per_surface', max_items_per_surface_value)
  );

  return public.admin_get_beta_synthetic_activity_status();
end;
$$;

revoke all on table public.beta_synthetic_activity_settings from public, anon, authenticated;
revoke all on table public.beta_synthetic_activities from public, anon, authenticated;
revoke all on function public.beta_synthetic_public_activities(text, uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.beta_synthetic_public_activities(text, uuid, uuid, integer) to authenticated;
revoke all on function public.admin_get_beta_synthetic_activity_status() from public, anon, authenticated;
grant execute on function public.admin_get_beta_synthetic_activity_status() to authenticated;
revoke all on function public.admin_set_beta_synthetic_activity(boolean, integer) from public, anon, authenticated;
grant execute on function public.admin_set_beta_synthetic_activity(boolean, integer) to authenticated;

comment on table public.beta_synthetic_activities is
  'Read-only disclosed AI/test activity. It is isolated from auth users and the real activity graph.';

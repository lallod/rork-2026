-- Remove anonymous/private profile exposure and make system-owned writes explicit.

create or replace function public.can_view_public_profile(
  target_user_id uuid,
  viewer_user_id uuid default auth.uid()
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    viewer_user_id is not null
    and public.is_public_dating_profile(target_user_id)
    and (
      target_user_id = viewer_user_id
      or not public.has_block_between(viewer_user_id, target_user_id)
    );
$$;

drop policy if exists "profiles_select_visible" on public.profiles;
create policy "profiles_select_visible" on public.profiles
for select using (
  user_id = (select auth.uid())
  or public.is_admin()
  or (
    (select auth.uid()) is not null
    and public.can_view_public_profile(user_id)
  )
);

drop policy if exists "own_or_admin_select_user_locations" on public.user_locations;
create policy "own_or_admin_select_user_locations" on public.user_locations
for select using (
  user_id = (select auth.uid())
  or public.is_admin()
);

create or replace function public.get_my_private_profile()
returns setof public.profiles
language sql
stable
security definer
set search_path = public
as $$
  select p.*
  from public.profiles p
  where auth.uid() is not null
    and p.user_id = auth.uid();
$$;

create or replace function public.public_profile_ages(target_user_ids uuid[])
returns table(user_id uuid, age integer)
language sql
stable
security definer
set search_path = public
as $$
  select
    p.user_id,
    extract(year from age(current_date, p.birthday))::integer as age
  from public.profiles p
  where auth.uid() is not null
    and p.user_id = any(coalesce(target_user_ids, array[]::uuid[]))
    and public.can_view_public_profile(p.user_id)
    and p.birthday is not null;
$$;

create or replace function public.public_profile_locations(target_user_ids uuid[])
returns table(
  user_id uuid,
  city text,
  country text,
  latitude double precision,
  longitude double precision
)
language sql
stable
security definer
set search_path = public
as $$
  select
    ul.user_id,
    ul.city,
    ul.country,
    case when ul.latitude is null then null else round(ul.latitude::numeric, 1)::double precision end,
    case when ul.longitude is null then null else round(ul.longitude::numeric, 1)::double precision end
  from public.user_locations ul
  where auth.uid() is not null
    and ul.user_id = any(coalesce(target_user_ids, array[]::uuid[]))
    and public.can_view_public_profile(ul.user_id);
$$;

-- A profile owner can read private fields through get_my_private_profile(). Direct
-- cross-profile reads are restricted to fields intentionally used in public UI.
revoke select on table public.profiles from anon, authenticated;
grant select (
  user_id,
  display_name,
  gender,
  bio,
  about,
  occupation,
  education,
  interests,
  role,
  status,
  profile_completed_at,
  deleted_at,
  profile_visibility,
  verification_status,
  verified_at,
  online,
  last_active_at,
  zodiac_sign,
  personality_type,
  completion_score,
  is_synthetic_user
) on table public.profiles to authenticated;

create or replace function public.guard_moderation_status_admin_owned()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status is not distinct from old.status then
    return new;
  end if;

  if auth.role() = 'service_role'
    or public.is_admin()
    or session_user in ('postgres', 'supabase_admin') then
    return new;
  end if;

  raise exception 'Moderation status is controlled by administrators.'
    using errcode = '42501';
end;
$$;

do $$
declare
  target_table record;
begin
  for target_table in
    select c.table_name
    from information_schema.columns c
    where c.table_schema = 'public'
      and c.column_name = 'status'
      and c.udt_name = 'moderation_status'
  loop
    execute format(
      'drop trigger if exists moderation_status_admin_owned_guard on public.%I',
      target_table.table_name
    );
    execute format(
      'create trigger moderation_status_admin_owned_guard before update of status on public.%I for each row execute function public.guard_moderation_status_admin_owned()',
      target_table.table_name
    );
  end loop;
end;
$$;

-- PostgreSQL grants EXECUTE on new functions to PUBLIC by default. Remove that
-- inheritance from every security-definer function and restore only deliberate
-- client boundaries. Trigger functions remain executable by their triggers.
do $$
declare
  secured_function record;
begin
  for secured_function in
    select
      p.oid::regprocedure as signature,
      p.prosrc ~* '\m(insert|update|delete|merge|truncate)\M' as contains_write_statement
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prosecdef
  loop
    execute format(
      'revoke all on function %s from public, anon, authenticated',
      secured_function.signature
    );
    execute format(
      'grant execute on function %s to service_role',
      secured_function.signature
    );

    if not secured_function.contains_write_statement then
      execute format(
        'grant execute on function %s to authenticated',
        secured_function.signature
      );
    end if;
  end loop;
end;
$$;

grant execute on function public.validate_beta_invite(text, text) to anon, authenticated;
grant execute on function public.accept_beta_invite(text) to authenticated;
grant execute on function public.create_dating_conversation(uuid) to authenticated;
grant execute on function public.create_match_from_dating_action(uuid, uuid) to authenticated;
grant execute on function public.unmatch_dating_pair(uuid, uuid) to authenticated;
grant execute on function public.assign_synthetic_photo_pool(integer, boolean) to authenticated;
grant execute on function public.sync_synthetic_profile_photos_from_pool() to authenticated;
grant execute on function public.get_my_private_profile() to authenticated;
grant execute on function public.public_profile_ages(uuid[]) to authenticated;
grant execute on function public.public_profile_locations(uuid[]) to authenticated;

revoke all on function public.create_real_activity_notification(uuid, text, text, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.create_real_activity_notification(uuid, text, text, text, jsonb)
  to service_role;

-- Keep admin sessions, audit actors, and review sign-offs tied to active real admins.

create or replace function public.is_active_admin_profile(profile_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.user_id = profile_user_id
      and p.deleted_at is null
      and p.status = 'active'
      and p.role in ('admin', 'super_admin')
      and coalesce(p.is_synthetic_user, false) = false
  )
$$;

create or replace function public.cleanup_admin_audit_dependents_for_unavailable_profile(profile_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_active_admin_profile(profile_user_id) then
    return;
  end if;

  delete from public.admin_sessions
  where admin_id = profile_user_id
     or admin_id is null;

  update public.admin_actions
  set admin_id = null
  where admin_id = profile_user_id;

  update public.moderation_status_events
  set actor_id = null
  where actor_id = profile_user_id;

  update public.reports
  set resolved_by = null
  where resolved_by = profile_user_id;

  update public.content_moderation_queue
  set reviewed_by = null
  where reviewed_by = profile_user_id;

  update public.profile_verifications
  set reviewed_by = null
  where reviewed_by = profile_user_id;

  update public.profile_photos
  set reviewed_by = null
  where reviewed_by = profile_user_id;

  update public.profile_photo_reviews
  set reviewed_by = null
  where reviewed_by = profile_user_id;
end;
$$;

create or replace function public.cleanup_orphan_admin_audit_dependents()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.admin_sessions s
  where s.admin_id is null
     or not public.is_active_admin_profile(s.admin_id);

  update public.admin_actions aa
  set admin_id = null
  where aa.admin_id is not null
    and not public.is_active_admin_profile(aa.admin_id);

  update public.moderation_status_events mse
  set actor_id = null
  where mse.actor_id is not null
    and not public.is_active_admin_profile(mse.actor_id);

  update public.reports r
  set resolved_by = null
  where r.resolved_by is not null
    and not public.is_active_admin_profile(r.resolved_by);

  update public.content_moderation_queue cmq
  set reviewed_by = null
  where cmq.reviewed_by is not null
    and not public.is_active_admin_profile(cmq.reviewed_by);

  update public.profile_verifications pv
  set reviewed_by = null
  where pv.reviewed_by is not null
    and not public.is_active_admin_profile(pv.reviewed_by);

  update public.profile_photos pp
  set reviewed_by = null
  where pp.reviewed_by is not null
    and not public.is_active_admin_profile(pp.reviewed_by);

  update public.profile_photo_reviews ppr
  set reviewed_by = null
  where ppr.reviewed_by is not null
    and not public.is_active_admin_profile(ppr.reviewed_by);

  update public.profile_photo_reviews ppr
  set status = 'hidden',
      reviewed_at = coalesce(ppr.reviewed_at, now())
  where ppr.status = 'pending'
    and (
      not public.is_real_active_profile(ppr.user_id)
      or not exists (
        select 1
        from public.profile_photos pp
        where pp.id = ppr.profile_photo_id
          and pp.user_id = ppr.user_id
          and pp.deleted_at is null
          and pp.status = 'pending'
      )
    );
end;
$$;

create or replace function public.cleanup_profile_admin_audit_dependents_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.role = new.role
    and old.status = new.status
    and old.deleted_at is not distinct from new.deleted_at
    and coalesce(old.is_synthetic_user, false) = coalesce(new.is_synthetic_user, false) then
    return new;
  end if;

  if not public.is_active_admin_profile(new.user_id) then
    perform public.cleanup_admin_audit_dependents_for_unavailable_profile(new.user_id);
  end if;

  perform public.cleanup_orphan_admin_audit_dependents();
  return new;
end;
$$;

drop trigger if exists profiles_admin_audit_dependents_cleanup on public.profiles;
create trigger profiles_admin_audit_dependents_cleanup
after update of role, status, deleted_at, is_synthetic_user on public.profiles
for each row
execute function public.cleanup_profile_admin_audit_dependents_trigger();

create or replace function public.guard_admin_session_active_admin()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.admin_id is null or not public.is_active_admin_profile(new.admin_id) then
    raise exception 'Admin session requires an active real admin profile.';
  end if;

  return new;
end;
$$;

drop trigger if exists admin_sessions_active_admin_guard on public.admin_sessions;
create trigger admin_sessions_active_admin_guard
before insert or update of admin_id on public.admin_sessions
for each row
execute function public.guard_admin_session_active_admin();

create or replace function public.guard_admin_action_active_admin()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.admin_id is not null and not public.is_active_admin_profile(new.admin_id) then
    raise exception 'Admin action requires an active real admin profile.';
  end if;

  if nullif(trim(new.action), '') is null then
    raise exception 'Admin action requires an action name.';
  end if;

  return new;
end;
$$;

drop trigger if exists admin_actions_active_admin_guard on public.admin_actions;
create trigger admin_actions_active_admin_guard
before insert or update of admin_id, action on public.admin_actions
for each row
execute function public.guard_admin_action_active_admin();

create or replace function public.guard_moderation_status_event_admin_actor()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.actor_id is not null and not public.is_active_admin_profile(new.actor_id) then
    raise exception 'Moderation status event actor requires an active real admin profile.';
  end if;

  if nullif(trim(new.target_type), '') is null or new.target_id is null or nullif(trim(new.next_status), '') is null then
    raise exception 'Moderation status event requires target and next status.';
  end if;

  return new;
end;
$$;

drop trigger if exists moderation_status_events_admin_actor_guard on public.moderation_status_events;
create trigger moderation_status_events_admin_actor_guard
before insert or update of actor_id, target_type, target_id, next_status on public.moderation_status_events
for each row
execute function public.guard_moderation_status_event_admin_actor();

create or replace function public.guard_report_resolution_admin()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.resolved_by is not null and not public.is_active_admin_profile(new.resolved_by) then
    raise exception 'Report resolution requires an active real admin profile.';
  end if;

  return new;
end;
$$;

drop trigger if exists reports_resolution_admin_guard on public.reports;
create trigger reports_resolution_admin_guard
before insert or update of resolved_by on public.reports
for each row
execute function public.guard_report_resolution_admin();

create or replace function public.guard_content_moderation_queue_admin_review()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.reviewed_by is not null and not public.is_active_admin_profile(new.reviewed_by) then
    raise exception 'Content moderation review requires an active real admin profile.';
  end if;

  if new.status = 'pending' and not public.is_visible_moderation_target(new.target_type, new.target_id) then
    raise exception 'Pending moderation queue target is not visible.';
  end if;

  return new;
end;
$$;

drop trigger if exists content_moderation_queue_admin_review_guard on public.content_moderation_queue;
create trigger content_moderation_queue_admin_review_guard
before insert or update of target_type, target_id, status, reviewed_by on public.content_moderation_queue
for each row
execute function public.guard_content_moderation_queue_admin_review();

create or replace function public.guard_profile_photo_review_admin_review()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.reviewed_by is not null and not public.is_active_admin_profile(new.reviewed_by) then
    raise exception 'Profile photo review requires an active real admin profile.';
  end if;

  if new.status = 'pending' and (
    not public.is_real_active_profile(new.user_id)
    or not exists (
      select 1
      from public.profile_photos pp
      where pp.id = new.profile_photo_id
        and pp.user_id = new.user_id
        and pp.deleted_at is null
        and pp.status = 'pending'
    )
  ) then
    raise exception 'Pending profile photo review requires a pending visible profile photo.';
  end if;

  return new;
end;
$$;

drop trigger if exists profile_photo_reviews_admin_review_guard on public.profile_photo_reviews;
create trigger profile_photo_reviews_admin_review_guard
before insert or update of profile_photo_id, user_id, status, reviewed_by on public.profile_photo_reviews
for each row
execute function public.guard_profile_photo_review_admin_review();

create or replace function public.guard_profile_media_review_admin()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.reviewed_by is not null and not public.is_active_admin_profile(new.reviewed_by) then
    raise exception 'Media review requires an active real admin profile.';
  end if;

  return new;
end;
$$;

drop trigger if exists profile_photos_review_admin_guard on public.profile_photos;
create trigger profile_photos_review_admin_guard
before insert or update of reviewed_by on public.profile_photos
for each row
execute function public.guard_profile_media_review_admin();

drop trigger if exists profile_verifications_review_admin_guard on public.profile_verifications;
create trigger profile_verifications_review_admin_guard
before insert or update of reviewed_by on public.profile_verifications
for each row
execute function public.guard_profile_media_review_admin();

create or replace function public.guard_admin_role_permission_release()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role_key not in ('admin', 'super_admin') then
    raise exception 'Admin role permission role must be admin or super_admin.';
  end if;

  if nullif(trim(new.permission_key), '') is null then
    raise exception 'Admin role permission requires a permission key.';
  end if;

  return new;
end;
$$;

drop trigger if exists admin_role_permissions_release_guard on public.admin_role_permissions;
create trigger admin_role_permissions_release_guard
before insert or update of role_key, permission_key, active on public.admin_role_permissions
for each row
execute function public.guard_admin_role_permission_release();

do $$
declare
  unavailable_admin_id uuid;
begin
  for unavailable_admin_id in
    select user_id
    from public.profiles
    where deleted_at is not null
      or status <> 'active'
      or role not in ('admin', 'super_admin')
      or coalesce(is_synthetic_user, false) = true
  loop
    perform public.cleanup_admin_audit_dependents_for_unavailable_profile(unavailable_admin_id);
  end loop;

  perform public.cleanup_orphan_admin_audit_dependents();
end $$;

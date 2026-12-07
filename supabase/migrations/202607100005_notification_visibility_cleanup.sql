-- Automatically hide notifications and push devices when their targets become unavailable.

create or replace function public.is_real_active_profile(profile_user_id uuid)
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
      and coalesce(p.is_synthetic_user, false) = false
  )
$$;

create or replace function public.create_real_activity_notification(
  recipient_user_id uuid,
  notification_type text,
  notification_title text,
  notification_body text,
  notification_data jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  created_notification_id uuid;
  actor_id uuid;
begin
  if recipient_user_id is null
    or notification_type is null
    or nullif(trim(notification_title), '') is null then
    return null;
  end if;

  if not public.is_real_active_profile(recipient_user_id) then
    return null;
  end if;

  if coalesce(notification_data, '{}'::jsonb) ? 'actorId'
    and notification_data->>'actorId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    actor_id := (notification_data->>'actorId')::uuid;
    if not public.is_real_active_profile(actor_id) then
      return null;
    end if;
  end if;

  insert into public.notifications(user_id, type, title, body, data)
  values (
    recipient_user_id,
    notification_type,
    notification_title,
    notification_body,
    coalesce(notification_data, '{}'::jsonb)
  )
  returning id into created_notification_id;

  return created_notification_id;
end;
$$;

create or replace function public.cleanup_profile_visibility_dependents()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is null
    and new.status = 'active'
    and coalesce(new.is_synthetic_user, false) = false then
    return new;
  end if;

  update public.push_devices
  set disabled_at = coalesce(disabled_at, now()),
      updated_at = now()
  where user_id = new.user_id
    and disabled_at is null;

  update public.notifications
  set deleted_at = coalesce(deleted_at, now())
  where deleted_at is null
    and (
      user_id = new.user_id
      or (data->>'entityType' = 'profile' and data->>'entityId' = new.user_id::text)
      or data->>'actorId' = new.user_id::text
    );

  return new;
end;
$$;

drop trigger if exists profiles_visibility_dependents_cleanup on public.profiles;
create trigger profiles_visibility_dependents_cleanup
after update of status, deleted_at, is_synthetic_user on public.profiles
for each row
when (
  new.deleted_at is not null
  or new.status <> 'active'
  or coalesce(new.is_synthetic_user, false) = true
)
execute function public.cleanup_profile_visibility_dependents();

create or replace function public.cleanup_post_notification_dependents()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is null and new.status = 'approved' then
    return new;
  end if;

  update public.notifications
  set deleted_at = coalesce(deleted_at, now())
  where deleted_at is null
    and data->>'entityType' = 'post'
    and data->>'entityId' = new.id::text;

  return new;
end;
$$;

drop trigger if exists posts_notification_dependents_cleanup on public.posts;
create trigger posts_notification_dependents_cleanup
after update of status, deleted_at on public.posts
for each row
when (new.deleted_at is not null or new.status <> 'approved')
execute function public.cleanup_post_notification_dependents();

create or replace function public.cleanup_question_notification_dependents()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is null and new.status = 'approved' then
    return new;
  end if;

  update public.notifications
  set deleted_at = coalesce(deleted_at, now())
  where deleted_at is null
    and data->>'entityType' = 'question'
    and data->>'entityId' = new.id::text;

  return new;
end;
$$;

drop trigger if exists questions_notification_dependents_cleanup on public.questions;
create trigger questions_notification_dependents_cleanup
after update of status, deleted_at on public.questions
for each row
when (new.deleted_at is not null or new.status <> 'approved')
execute function public.cleanup_question_notification_dependents();

create or replace function public.cleanup_event_notification_dependents()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is null and new.status = 'approved' then
    return new;
  end if;

  update public.notifications
  set deleted_at = coalesce(deleted_at, now())
  where deleted_at is null
    and data->>'entityType' = 'event'
    and data->>'entityId' = new.id::text;

  return new;
end;
$$;

drop trigger if exists events_notification_dependents_cleanup on public.events;
create trigger events_notification_dependents_cleanup
after update of status, deleted_at on public.events
for each row
when (new.deleted_at is not null or new.status <> 'approved')
execute function public.cleanup_event_notification_dependents();

create or replace function public.cleanup_service_notification_dependents()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is null and new.status = 'approved' then
    return new;
  end if;

  update public.notifications
  set deleted_at = coalesce(deleted_at, now())
  where deleted_at is null
    and data->>'entityType' = 'service'
    and data->>'entityId' = new.id::text;

  return new;
end;
$$;

drop trigger if exists service_providers_notification_dependents_cleanup on public.service_providers;
create trigger service_providers_notification_dependents_cleanup
after update of status, deleted_at on public.service_providers
for each row
when (new.deleted_at is not null or new.status <> 'approved')
execute function public.cleanup_service_notification_dependents();

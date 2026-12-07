-- Notifications are system-created. Users may read and mark their own notifications, not forge content.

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

create or replace function public.guard_notification_content_immutable()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.role() = 'service_role' or public.is_admin() then
    return new;
  end if;

  if new.user_id is distinct from old.user_id
    or new.type is distinct from old.type
    or new.title is distinct from old.title
    or new.body is distinct from old.body
    or new.data is distinct from old.data
    or new.created_at is distinct from old.created_at then
    raise exception 'Notification content is system-controlled.';
  end if;

  return new;
end;
$$;

drop trigger if exists notifications_content_immutable_guard on public.notifications;
create trigger notifications_content_immutable_guard
before update of user_id, type, title, body, data, created_at on public.notifications
for each row
execute function public.guard_notification_content_immutable();

drop policy if exists "notifications_manage_own" on public.notifications;
drop policy if exists "notifications_admin_all" on public.notifications;
drop policy if exists "notifications_select_own_or_admin" on public.notifications;
drop policy if exists "notifications_mark_own_read" on public.notifications;

create policy "notifications_admin_all" on public.notifications
for all using (public.is_admin()) with check (public.is_admin());

create policy "notifications_select_own_or_admin" on public.notifications
for select using (
  public.is_admin()
  or user_id = (select auth.uid())
);

create policy "notifications_mark_own_read" on public.notifications
for update using (
  user_id = (select auth.uid())
) with check (
  user_id = (select auth.uid())
);

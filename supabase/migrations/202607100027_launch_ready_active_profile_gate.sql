-- "Active real profile" means launch-ready for production activity, not only status=active.
-- Account setup rows may use is_real_available_profile; public/activity rows use this stricter gate.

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
      and p.profile_completed_at is not null
      and coalesce(p.completion_score, 0) >= 70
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
begin
  if recipient_user_id is null
    or notification_type is null
    or nullif(trim(notification_title), '') is null then
    return null;
  end if;

  if not public.is_real_active_profile(recipient_user_id) then
    return null;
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

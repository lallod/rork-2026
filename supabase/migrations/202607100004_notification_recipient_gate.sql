-- Keep real activity notifications on real, active recipients only.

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

  if not exists (
    select 1
    from public.profiles p
    where p.user_id = recipient_user_id
      and p.deleted_at is null
      and p.status = 'active'
      and coalesce(p.is_synthetic_user, false) = false
  ) then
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

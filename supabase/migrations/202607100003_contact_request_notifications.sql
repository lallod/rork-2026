-- Notifications for real pre-conversation contact flows.

create or replace function public.notify_message_request_pending()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  actor_name text;
begin
  if new.status <> 'pending' or new.sender_id = new.receiver_id then
    return new;
  end if;

  actor_name := public.profile_display_name(new.sender_id);

  perform public.create_real_activity_notification(
    new.receiver_id,
    'message',
    'New message request',
    actor_name || ' wants to message you.',
    jsonb_build_object(
      'entityType', 'profile',
      'entityId', new.sender_id,
      'entityTitle', actor_name,
      'messageRequestId', new.id
    )
  );

  return new;
end;
$$;

drop trigger if exists message_requests_insert_real_activity_notification on public.message_requests;
create trigger message_requests_insert_real_activity_notification
after insert on public.message_requests
for each row
when (new.status = 'pending')
execute function public.notify_message_request_pending();

create or replace function public.notify_message_request_accepted()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  actor_name text;
begin
  if new.status <> 'accepted'
    or old.status = 'accepted'
    or new.sender_id = new.receiver_id then
    return new;
  end if;

  actor_name := public.profile_display_name(new.receiver_id);

  perform public.create_real_activity_notification(
    new.sender_id,
    'message',
    'Message request accepted',
    actor_name || ' accepted your message request.',
    jsonb_build_object(
      'entityType', 'profile',
      'entityId', new.receiver_id,
      'entityTitle', actor_name,
      'messageRequestId', new.id
    )
  );

  return new;
end;
$$;

drop trigger if exists message_requests_accept_real_activity_notification on public.message_requests;
create trigger message_requests_accept_real_activity_notification
after update of status on public.message_requests
for each row
when (new.status = 'accepted' and old.status <> 'accepted')
execute function public.notify_message_request_accepted();

create or replace function public.notify_service_contact()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  provider_owner_id uuid;
  provider_id uuid;
  service_title text;
  actor_name text;
begin
  select sp.owner_id, sp.id, s.title
  into provider_owner_id, provider_id, service_title
  from public.services s
  join public.service_providers sp on sp.id = s.provider_id
  where s.id = new.service_id
    and s.deleted_at is null
    and sp.deleted_at is null;

  if provider_owner_id is null or provider_owner_id = new.requester_id then
    return new;
  end if;

  actor_name := public.profile_display_name(new.requester_id);

  perform public.create_real_activity_notification(
    provider_owner_id,
    'service',
    'New service request',
    actor_name || ' contacted you about ' || coalesce(service_title, 'your service') || '.',
    jsonb_build_object(
      'entityType', 'service',
      'entityId', provider_id,
      'entityTitle', service_title,
      'actorId', new.requester_id,
      'serviceContactId', new.id,
      'serviceId', new.service_id
    )
  );

  return new;
end;
$$;

drop trigger if exists service_contacts_real_activity_notification on public.service_contacts;
create trigger service_contacts_real_activity_notification
after insert on public.service_contacts
for each row
execute function public.notify_service_contact();

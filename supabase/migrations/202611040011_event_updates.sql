-- Organizer announcements use the existing private notification/export/deletion lifecycle.
-- Message text stays in notification data; push previews remain generic.
create unique index notifications_event_update_once
  on public.notifications(user_id, (data->>'eventUpdateId'))
  where data->>'kind' = 'organizer_update';

create function public.get_event_update_receipt(p_event_id uuid, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); saved public.notifications%rowtype;
begin
  if actor is null or not public.is_real_active_profile(actor) or not exists (
    select 1 from public.events where id = p_event_id and organizer_id = actor and deleted_at is null
      and status in ('approved', 'pending')) then
    raise exception 'Event updates unavailable.' using errcode = '42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_event_id::text, 0));
  select * into saved from public.notifications where user_id = actor and id = p_request_id
    and data->>'kind' = 'organizer_update' and data->>'entityId' = p_event_id::text
    and data->>'actorId' = actor::text and data->>'senderCopy' = 'true';
  if not found then return null; end if;
  return jsonb_build_object('id', saved.id, 'eventId', p_event_id, 'senderId', actor,
    'message', saved.data->>'message', 'createdAt', saved.created_at,
    'recipientCount', (saved.data->>'recipientCount')::integer);
end;
$$;

create function public.send_event_update(p_event_id uuid, p_request_id uuid, p_message text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); target public.events%rowtype; receipt jsonb; delivered integer; message text := btrim(p_message);
begin
  if p_event_id is null or p_request_id is null or message is null or message !~ '[^[:space:]]' or char_length(message) not between 1 and 1000 then
    raise exception 'Invalid event update.' using errcode = '22023';
  end if;
  if actor is null or not public.is_real_active_profile(actor) then
    raise exception 'Event updates unavailable.' using errcode = '42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_event_id::text, 0));
  select * into target from public.events where id = p_event_id and organizer_id = actor
    and deleted_at is null and status = 'approved' for share;
  if not found then raise exception 'Event updates unavailable.' using errcode = '42501'; end if;
  receipt := public.get_event_update_receipt(p_event_id, p_request_id);
  if receipt is not null then
    if receipt->>'message' is distinct from message then
      raise exception 'Update request changed.' using errcode = 'PT409';
    end if;
    return receipt;
  end if;
  if coalesce(target.ends_at, target.starts_at + interval '1 day') <= now() then
    raise exception 'Event updates are closed.' using errcode = 'PT409';
  end if;
  if exists(select 1 from public.notifications where user_id = actor and data->>'kind' = 'organizer_update'
    and data->>'senderCopy' = 'true' and data->>'entityId' = p_event_id::text
    and created_at > now() - interval '1 minute') then
    raise exception 'Wait a minute before sending another update.' using errcode = 'PT429';
  end if;
  insert into public.notifications(user_id, type, title, body, data)
    select r.user_id, 'event', 'Organizer update', 'An organizer posted an event update.',
      jsonb_build_object('kind', 'organizer_update', 'eventUpdateId', p_request_id,
        'entityType', 'event', 'entityId', p_event_id, 'entityTitle', target.title,
        'actorId', actor, 'senderCopy', false, 'message', message)
    from public.event_rsvps r where r.event_id = p_event_id and r.status = 'going' and r.user_id <> actor
      and public.is_real_active_profile(r.user_id) and not public.has_block_between(actor, r.user_id);
  get diagnostics delivered = row_count;
  if delivered = 0 then raise exception 'No eligible attendees.' using errcode = 'PT409'; end if;
  insert into public.notifications(id, user_id, type, title, body, data)
    values(p_request_id, actor, 'event', 'Event update sent', 'Your event update was sent in the app.',
      jsonb_build_object('kind', 'organizer_update', 'eventUpdateId', p_request_id,
        'entityType', 'event', 'entityId', p_event_id, 'entityTitle', target.title,
        'actorId', actor, 'senderCopy', true, 'message', message, 'recipientCount', delivered));
  return public.get_event_update_receipt(p_event_id, p_request_id);
end;
$$;

create function public.get_event_updates(p_event_id uuid, p_before_at timestamptz default null, p_before_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare actor uuid := auth.uid(); target public.events%rowtype; items jsonb; eligible integer := 0;
  cursor_at timestamptz; cursor_id uuid; more boolean; last_sent timestamptz;
begin
  if actor is null or not public.is_real_active_profile(actor) then
    raise exception 'Event updates unavailable.' using errcode = '42501';
  end if;
  select * into target from public.events where id = p_event_id and deleted_at is null
    and (status = 'approved' or (status = 'pending' and organizer_id = actor))
    and public.is_real_active_profile(organizer_id);
  if not found or public.has_block_between(actor, target.organizer_id)
    or (actor <> target.organizer_id and not exists(select 1 from public.event_rsvps
      where event_id = p_event_id and user_id = actor and status = 'going')) then
    raise exception 'Event updates unavailable.' using errcode = '42501';
  end if;
  if (p_before_at is null) <> (p_before_id is null) then
    raise exception 'Invalid event update cursor.' using errcode = '22023';
  end if;
  if actor = target.organizer_id then
    select count(*) into eligible from public.event_rsvps where event_id = p_event_id and status = 'going'
      and user_id <> actor and public.is_real_active_profile(user_id) and not public.has_block_between(actor, user_id);
    select max(created_at) into last_sent from public.notifications where user_id = actor
      and data->>'kind' = 'organizer_update' and data->>'entityId' = p_event_id::text and data->>'senderCopy' = 'true';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'updateId', n.data->>'eventUpdateId',
    'message', n.data->>'message', 'createdAt', n.created_at,
    'recipientCount', case when actor = target.organizer_id then (n.data->>'recipientCount')::integer else null end)
    order by n.created_at desc, n.id desc), '[]'::jsonb) into items
  from (select * from public.notifications where user_id = actor and deleted_at is null
    and data->>'kind' = 'organizer_update' and data->>'entityId' = p_event_id::text
    and data->>'actorId' = target.organizer_id::text
    and (p_before_id is null or row(created_at, id) < row(p_before_at, p_before_id))
    order by created_at desc, id desc limit 30) n;
  cursor_at := (items -> -1 ->> 'createdAt')::timestamptz; cursor_id := (items -> -1 ->> 'id')::uuid;
  select exists(select 1 from public.notifications where user_id = actor and deleted_at is null
    and data->>'kind' = 'organizer_update' and data->>'entityId' = p_event_id::text
    and data->>'actorId' = target.organizer_id::text and row(created_at, id) < row(cursor_at, cursor_id)) into more;
  return jsonb_build_object('eventId', p_event_id, 'viewerId', actor, 'ownerId', target.organizer_id,
    'title', target.title, 'eligibleCount', eligible,
    'canSend', actor = target.organizer_id and target.status = 'approved' and eligible > 0
      and coalesce(target.ends_at, target.starts_at + interval '1 day') > now()
      and (last_sent is null or last_sent <= now() - interval '1 minute'),
    'items', items, 'nextCursor', case when more then jsonb_build_object('at', cursor_at, 'id', cursor_id) else null end);
end;
$$;

revoke all on function public.get_event_update_receipt(uuid,uuid), public.send_event_update(uuid,uuid,text),
  public.get_event_updates(uuid,timestamptz,uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_event_update_receipt(uuid,uuid), public.send_event_update(uuid,uuid,text),
  public.get_event_updates(uuid,timestamptz,uuid) to authenticated;

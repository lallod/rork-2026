-- Waitlist receipts share the existing RSVP export and deletion lifecycle.
alter table public.event_rsvps
  add column waitlist_joined_at timestamptz,
  add column waitlist_revision integer not null default 0 check (waitlist_revision >= 0),
  add column waitlist_action_id uuid,
  add column waitlist_actor_id uuid references public.profiles(user_id) on delete set null,
  add column waitlist_action text check (waitlist_action in ('join', 'leave', 'admit', 'remove')),
  add constraint event_waitlist_timestamp check (status <> 'waitlisted' or waitlist_joined_at is not null);

create function public.guard_event_waitlist_authority()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      if new.status = 'waitlisted' or new.waitlist_joined_at is not null or new.waitlist_revision <> 0
        or new.waitlist_action_id is not null or new.waitlist_actor_id is not null or new.waitlist_action is not null then
        raise exception 'Use the event waitlist action.' using errcode = '42501';
      end if;
    elsif row(new.waitlist_joined_at, new.waitlist_revision, new.waitlist_action_id, new.waitlist_actor_id, new.waitlist_action)
      is distinct from row(old.waitlist_joined_at, old.waitlist_revision, old.waitlist_action_id, old.waitlist_actor_id, old.waitlist_action)
      or (new.status = 'waitlisted' and new.status is distinct from old.status) then
      raise exception 'Use the event waitlist action.' using errcode = '42501';
    end if;
    if tg_op = 'UPDATE' and new.status is distinct from old.status then
      new.waitlist_joined_at := null;
      new.waitlist_revision := old.waitlist_revision + 1;
      new.waitlist_action_id := null;
      new.waitlist_actor_id := null;
      new.waitlist_action := null;
    end if;
  end if;
  return new;
end;
$$;
create trigger event_rsvps_waitlist_authority before insert or update on public.event_rsvps
for each row execute function public.guard_event_waitlist_authority();

create function public.event_waitlist_head(p_event_id uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select r.user_id from public.event_rsvps r join public.events e on e.id = r.event_id
  where r.event_id = p_event_id and r.status = 'waitlisted' and r.user_id <> e.organizer_id
    and public.is_real_active_profile(r.user_id) and not public.has_block_between(r.user_id, e.organizer_id)
  order by r.waitlist_joined_at, r.user_id limit 1
$$;

-- The existing going-capacity trigger remains the final capacity guard.
create function public.guard_event_waitlist_order()
returns trigger language plpgsql security definer set search_path = '' as $$
declare head uuid; owner uuid;
begin
  if new.status <> 'going' then return new; end if;
  if tg_op = 'UPDATE' and old.status = 'going' then return new; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.event_id::text, 0));
  if tg_op = 'INSERT' and exists(select 1 from public.event_rsvps
    where event_id = new.event_id and user_id = new.user_id and status = 'going') then return new; end if;
  head := public.event_waitlist_head(new.event_id);
  if head is null then return new; end if;
  select organizer_id into owner from public.events where id = new.event_id;
  if tg_op = 'UPDATE' and old.status = 'waitlisted' and head = new.user_id and auth.uid() = owner
    and new.waitlist_actor_id = owner and new.waitlist_action = 'admit' and new.waitlist_action_id is not null
    and new.waitlist_action_id is distinct from old.waitlist_action_id
    and new.waitlist_revision = old.waitlist_revision + 1 and new.waitlist_joined_at is null then return new; end if;
  raise exception 'A waitlist place must be assigned by the organizer.' using errcode = 'PT409';
end;
$$;
create trigger event_rsvps_waitlist_order before insert or update of status on public.event_rsvps
for each row execute function public.guard_event_waitlist_order();

create function public.get_event_waitlist_entry(p_event_id uuid, p_user_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare actor uuid := auth.uid(); owner uuid; target public.event_rsvps%rowtype;
begin
  if actor is null or not public.is_real_active_profile(actor) then
    raise exception 'Event waitlist unavailable.' using errcode = '42501';
  end if;
  select organizer_id into owner from public.events where id = p_event_id and deleted_at is null
    and (status = 'approved' or (status = 'pending' and organizer_id = actor))
    and public.is_real_active_profile(organizer_id);
  if owner is null or (actor <> p_user_id and actor <> owner) or public.has_block_between(actor, owner) then
    raise exception 'Event waitlist unavailable.' using errcode = '42501';
  end if;
  select * into target from public.event_rsvps where event_id = p_event_id and user_id = p_user_id;
  if not found then return null; end if;
  return jsonb_build_object('eventId', p_event_id, 'userId', p_user_id, 'status', target.status,
    'createdAt', target.created_at, 'joinedAt', target.waitlist_joined_at, 'revision', target.waitlist_revision,
    'actionId', target.waitlist_action_id, 'actorId', target.waitlist_actor_id, 'action', target.waitlist_action);
end;
$$;

create function public.get_event_waitlist(p_event_id uuid, p_after_joined_at timestamptz default null, p_after_user_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare actor uuid := auth.uid(); target public.events%rowtype; own jsonb; guests jsonb := '[]'::jsonb;
  going_count bigint; waiting_count bigint; position bigint; cursor_at timestamptz; cursor_id uuid; more boolean;
begin
  own := public.get_event_waitlist_entry(p_event_id, actor);
  select * into target from public.events where id = p_event_id;
  if (p_after_joined_at is null) <> (p_after_user_id is null)
    or (actor <> target.organizer_id and p_after_user_id is not null) then
    raise exception 'Invalid waitlist cursor.' using errcode = '22023';
  end if;
  select count(*) filter(where status = 'going'), count(*) filter(where status = 'waitlisted')
    into going_count, waiting_count from public.event_rsvps where event_id = p_event_id;
  if own ->> 'status' = 'waitlisted' then
    select count(*) into position from public.event_rsvps where event_id = p_event_id and status = 'waitlisted'
      and public.is_real_active_profile(user_id) and not public.has_block_between(user_id, target.organizer_id)
      and row(waitlist_joined_at, user_id) <= row((own ->> 'joinedAt')::timestamptz, actor);
  end if;
  if actor = target.organizer_id then
    select coalesce(jsonb_agg(jsonb_build_object('userId', r.user_id,
      'name', case when public.is_real_active_profile(r.user_id) and not public.has_block_between(r.user_id, actor) then p.display_name else null end,
      'createdAt', r.created_at, 'joinedAt', r.waitlist_joined_at, 'revision', r.waitlist_revision,
      'available', public.is_real_active_profile(r.user_id) and not public.has_block_between(r.user_id, actor) and r.user_id <> actor
    ) order by r.waitlist_joined_at, r.user_id), '[]'::jsonb) into guests
    from (select * from public.event_rsvps where event_id = p_event_id and status = 'waitlisted'
      and (p_after_user_id is null or row(waitlist_joined_at, user_id) > row(p_after_joined_at, p_after_user_id))
      order by waitlist_joined_at, user_id limit 30) r left join public.profiles p on p.user_id = r.user_id;
    cursor_at := (guests -> -1 ->> 'joinedAt')::timestamptz; cursor_id := (guests -> -1 ->> 'userId')::uuid;
    select exists(select 1 from public.event_rsvps where event_id = p_event_id and status = 'waitlisted'
      and row(waitlist_joined_at, user_id) > row(cursor_at, cursor_id)) into more;
  end if;
  return jsonb_build_object('eventId', p_event_id, 'viewerId', actor, 'ownerId', target.organizer_id,
    'title', target.title, 'status', target.status, 'capacity', target.capacity, 'going', going_count, 'waiting', waiting_count,
    'open', target.status = 'approved' and target.starts_at > now(), 'own', own, 'position', position, 'guests', guests,
    'canJoin', actor <> target.organizer_id and target.status = 'approved' and target.starts_at > now()
      and target.capacity is not null and coalesce(own ->> 'status', '') not in ('going', 'waitlisted')
      and (going_count >= target.capacity or public.event_waitlist_head(p_event_id) is not null),
    'headId', case when actor = target.organizer_id then public.event_waitlist_head(p_event_id) else null end,
    'nextCursor', case when more then jsonb_build_object('joinedAt', cursor_at, 'userId', cursor_id) else null end);
end;
$$;

create function public.set_event_waitlist(p_event_id uuid, p_user_id uuid, p_created_at timestamptz,
  p_expected_revision integer, p_action text, p_action_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); event public.events%rowtype; target public.event_rsvps%rowtype; present boolean;
begin
  if p_event_id is null or p_user_id is null or p_expected_revision is null or p_expected_revision < 0
    or p_expected_revision >= 2147483647 or p_action is null or p_action not in ('join', 'leave', 'admit', 'remove') or p_action_id is null then
    raise exception 'Invalid waitlist action.' using errcode = '22023';
  end if;
  if actor is null or not public.is_real_active_profile(actor) then
    raise exception 'Event waitlist unavailable.' using errcode = '42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_event_id::text, 0));
  select * into event from public.events where id = p_event_id and deleted_at is null and status = 'approved'
    and public.is_real_active_profile(organizer_id) for share;
  if not found or p_user_id = event.organizer_id or public.has_block_between(actor, event.organizer_id)
    or (p_action in ('join', 'leave') and actor <> p_user_id)
    or (p_action in ('admit', 'remove') and actor <> event.organizer_id) then
    raise exception 'Event waitlist unavailable.' using errcode = '42501';
  end if;
  select * into target from public.event_rsvps where event_id = p_event_id and user_id = p_user_id for update;
  present := found;
  if present and target.waitlist_action_id = p_action_id and target.waitlist_actor_id = actor
    and target.waitlist_action = p_action and target.waitlist_revision = p_expected_revision + 1
    and (target.created_at = p_created_at or (p_action = 'join' and p_created_at is null and p_expected_revision = 0)) then
    return public.get_event_waitlist_entry(p_event_id, p_user_id);
  end if;
  if (present and (p_created_at is null or target.created_at <> p_created_at or target.waitlist_revision <> p_expected_revision or target.waitlist_action_id = p_action_id))
    or (not present and (p_created_at is not null or p_expected_revision <> 0 or p_action <> 'join')) then
    raise exception 'Waitlist changed. Refresh and try again.' using errcode = 'PT409';
  end if;
  if p_action = 'join' then
    if event.starts_at <= now() or event.capacity is null or target.status in ('going', 'waitlisted')
      or (public.event_waitlist_head(p_event_id) is null and (select count(*) from public.event_rsvps where event_id = p_event_id and status = 'going') < event.capacity) then
      raise exception 'Waitlist is not available for this RSVP.' using errcode = 'PT409';
    end if;
  else
    if target.status <> 'waitlisted' then raise exception 'Member is no longer waiting.' using errcode = 'PT409'; end if;
    if p_action = 'admit' and (event.starts_at <= now() or public.event_waitlist_head(p_event_id) is distinct from p_user_id
      or not public.is_real_active_profile(p_user_id) or public.has_block_between(p_user_id, actor)) then
      raise exception 'Waitlist changed. Refresh and try again.' using errcode = 'PT409';
    end if;
  end if;
  if not present then
    insert into public.event_rsvps(event_id, user_id, status, waitlist_joined_at, waitlist_revision, waitlist_action_id, waitlist_actor_id, waitlist_action)
      values(p_event_id, p_user_id, 'waitlisted', clock_timestamp(), 1, p_action_id, actor, p_action);
  else
    update public.event_rsvps set status = case p_action when 'join' then 'waitlisted' when 'admit' then 'going' else 'not_going' end,
      waitlist_joined_at = case when p_action = 'join' then clock_timestamp() else null end,
      waitlist_revision = waitlist_revision + 1, waitlist_action_id = p_action_id, waitlist_actor_id = actor, waitlist_action = p_action
      where event_id = p_event_id and user_id = p_user_id;
  end if;
  return public.get_event_waitlist_entry(p_event_id, p_user_id);
end;
$$;

revoke all on function public.guard_event_waitlist_authority(), public.event_waitlist_head(uuid), public.guard_event_waitlist_order(),
  public.get_event_waitlist_entry(uuid,uuid), public.get_event_waitlist(uuid,timestamptz,uuid),
  public.set_event_waitlist(uuid,uuid,timestamptz,integer,text,uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_event_waitlist_entry(uuid,uuid), public.get_event_waitlist(uuid,timestamptz,uuid),
  public.set_event_waitlist(uuid,uuid,timestamptz,integer,text,uuid) to authenticated;

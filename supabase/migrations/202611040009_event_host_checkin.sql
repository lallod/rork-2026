-- Check-in metadata follows the existing RSVP's export and deletion lifecycle.
alter table public.event_rsvps
  add column checkin_at timestamptz,
  add column checkin_revision integer not null default 0 check (checkin_revision >= 0),
  add column checkin_action_id uuid,
  add column checkin_actor_id uuid references public.profiles(user_id) on delete set null;

create function public.guard_event_checkin_authority()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      if new.checkin_at is not null or new.checkin_revision <> 0
        or new.checkin_action_id is not null or new.checkin_actor_id is not null then
        raise exception 'Check-in is organizer managed.' using errcode = '42501';
      end if;
    elsif row(new.checkin_at, new.checkin_revision, new.checkin_action_id, new.checkin_actor_id)
      is distinct from row(old.checkin_at, old.checkin_revision, old.checkin_action_id, old.checkin_actor_id) then
      raise exception 'Check-in is organizer managed.' using errcode = '42501';
    end if;
  end if;
  if tg_op = 'UPDATE' and new.status is distinct from old.status and new.status <> 'going' then
    new.checkin_at := null;
    new.checkin_revision := old.checkin_revision + 1;
    new.checkin_action_id := null;
    new.checkin_actor_id := null;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_event_checkin_authority() from public, anon, authenticated, service_role;
create trigger event_rsvps_checkin_authority before insert or update on public.event_rsvps
for each row execute function public.guard_event_checkin_authority();

create function public.get_event_host_attendance(p_event_id uuid, p_after_user_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  target public.events%rowtype;
  guests jsonb;
  going_count bigint;
  checked_count bigint;
  has_more boolean;
  cursor_id uuid;
begin
  if actor is null or not public.is_real_active_profile(actor) then
    raise exception 'Event host access unavailable.' using errcode = '42501';
  end if;
  select * into target from public.events where id = p_event_id and organizer_id = actor
    and deleted_at is null and status in ('pending', 'approved');
  if not found then raise exception 'Event host access unavailable.' using errcode = '42501'; end if;
  select count(*), count(*) filter(where checkin_at is not null) into going_count, checked_count
    from public.event_rsvps where event_id = p_event_id and status = 'going';
  select coalesce(jsonb_agg(jsonb_build_object(
    'userId', r.user_id, 'name', case when public.is_real_active_profile(r.user_id) then p.display_name else null end,
    'createdAt', r.created_at, 'checkedInAt', r.checkin_at, 'revision', r.checkin_revision,
    'available', public.is_real_active_profile(r.user_id) and r.user_id <> actor
  ) order by r.user_id), '[]'::jsonb) into guests
  from (select * from public.event_rsvps where event_id = p_event_id and status = 'going'
    and (p_after_user_id is null or user_id > p_after_user_id) order by user_id limit 30) r
  left join public.profiles p on p.user_id = r.user_id;
  cursor_id := (guests -> -1 ->> 'userId')::uuid;
  select exists(select 1 from public.event_rsvps where event_id = p_event_id and status = 'going'
    and user_id > cursor_id) into has_more;
  return jsonb_build_object('eventId', p_event_id, 'ownerId', actor, 'title', target.title,
    'status', target.status, 'capacity', target.capacity, 'going', going_count, 'checkedIn', checked_count,
    'guests', guests, 'nextCursor', case when has_more then cursor_id else null end);
end;
$$;

create function public.get_event_host_guest(p_event_id uuid, p_user_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare actor uuid := auth.uid(); target public.event_rsvps%rowtype;
begin
  if actor is null or not public.is_real_active_profile(actor) or not exists(
    select 1 from public.events where id = p_event_id and organizer_id = actor and deleted_at is null and status = 'approved'
  ) then raise exception 'Event host access unavailable.' using errcode = '42501'; end if;
  select * into target from public.event_rsvps where event_id = p_event_id and user_id = p_user_id and status = 'going';
  if not found then raise exception 'Guest is no longer attending.' using errcode = 'PT409'; end if;
  return jsonb_build_object('eventId', p_event_id, 'ownerId', actor, 'userId', p_user_id,
    'createdAt', target.created_at, 'checkedInAt', target.checkin_at, 'revision', target.checkin_revision,
    'actionId', target.checkin_action_id);
end;
$$;

create function public.set_event_guest_checkin(p_event_id uuid, p_user_id uuid, p_created_at timestamptz,
  p_expected_revision integer, p_checked_in boolean, p_action_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); target public.event_rsvps%rowtype;
begin
  if p_event_id is null or p_user_id is null or p_created_at is null or p_expected_revision is null
    or p_expected_revision < 0 or p_checked_in is null or p_action_id is null then
    raise exception 'Invalid check-in request.' using errcode = '22023';
  end if;
  if actor is null or actor = p_user_id or not public.is_real_active_profile(actor) then
    raise exception 'Event host access unavailable.' using errcode = '42501';
  end if;
  -- Same event lock as the existing capacity guard; lock the RSVP before changing it.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_event_id::text, 0));
  perform 1 from public.events where id = p_event_id and organizer_id = actor
    and deleted_at is null and status = 'approved' for share;
  if not found then raise exception 'Event host access unavailable.' using errcode = '42501'; end if;
  select * into target from public.event_rsvps where event_id = p_event_id and user_id = p_user_id for update;
  if not found or target.status <> 'going' or target.created_at <> p_created_at then
    raise exception 'Guest is no longer attending.' using errcode = 'PT409';
  end if;
  if target.checkin_action_id = p_action_id and target.checkin_revision = p_expected_revision + 1
    and (target.checkin_at is not null) = p_checked_in and target.checkin_actor_id = actor then
    return public.get_event_host_guest(p_event_id, p_user_id);
  end if;
  if target.checkin_revision <> p_expected_revision or target.checkin_action_id = p_action_id then
    raise exception 'Attendance changed. Refresh and try again.' using errcode = 'PT409';
  end if;
  if p_checked_in and not public.is_real_active_profile(p_user_id) then
    raise exception 'Guest is unavailable.' using errcode = '42501';
  end if;
  update public.event_rsvps set checkin_at = case when p_checked_in then clock_timestamp() else null end,
    checkin_revision = checkin_revision + 1, checkin_action_id = p_action_id, checkin_actor_id = actor
    where event_id = p_event_id and user_id = p_user_id;
  return public.get_event_host_guest(p_event_id, p_user_id);
end;
$$;

revoke all on function public.get_event_host_attendance(uuid,uuid), public.get_event_host_guest(uuid,uuid),
  public.set_event_guest_checkin(uuid,uuid,timestamptz,integer,boolean,uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_event_host_attendance(uuid,uuid), public.get_event_host_guest(uuid,uuid),
  public.set_event_guest_checkin(uuid,uuid,timestamptz,integer,boolean,uuid) to authenticated;

-- Serialize pair-scoped conversation creation and capacity-scoped RSVP writes.

create or replace function public.create_dating_conversation(target_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  requester_user_id uuid := auth.uid();
  existing_conversation_id uuid;
  created_conversation_id uuid;
  related_match_id uuid;
  pair_lock_key text;
begin
  if not public.can_start_dating_conversation(target_user_id, requester_user_id) then
    raise exception 'Dating conversation requires a match or accepted message request'
      using errcode = '42501';
  end if;

  pair_lock_key := least(requester_user_id::text, target_user_id::text)
    || ':' || greatest(requester_user_id::text, target_user_id::text);
  perform pg_advisory_xact_lock(hashtextextended(pair_lock_key, 0));

  select cm_requester.conversation_id
    into existing_conversation_id
  from public.conversation_members cm_requester
  join public.conversation_members cm_target
    on cm_target.conversation_id = cm_requester.conversation_id
  join public.conversations c
    on c.id = cm_requester.conversation_id
  where cm_requester.user_id = requester_user_id
    and cm_target.user_id = target_user_id
    and c.deleted_at is null
    and (
      select count(*)
      from public.conversation_members member_count
      where member_count.conversation_id = c.id
    ) = 2
  order by c.created_at asc
  limit 1;

  if existing_conversation_id is not null then
    return existing_conversation_id;
  end if;

  select m.id
    into related_match_id
  from public.matches m
  where m.unmatched_at is null
    and (
      (m.user_a_id = requester_user_id and m.user_b_id = target_user_id)
      or (m.user_a_id = target_user_id and m.user_b_id = requester_user_id)
    )
  order by m.created_at asc
  limit 1;

  insert into public.conversations(match_id)
  values (related_match_id)
  returning id into created_conversation_id;

  insert into public.conversation_members(conversation_id, user_id)
  values
    (created_conversation_id, requester_user_id),
    (created_conversation_id, target_user_id)
  on conflict do nothing;

  return created_conversation_id;
end;
$$;

revoke all on function public.create_dating_conversation(uuid) from public, anon;
grant execute on function public.create_dating_conversation(uuid) to authenticated;

create or replace function public.guard_event_rsvp_capacity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  event_capacity integer;
  occupied_places integer;
begin
  if new.status <> 'going' then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(new.event_id::text, 0));

  select e.capacity
    into event_capacity
  from public.events e
  where e.id = new.event_id
    and e.status = 'approved'
    and e.deleted_at is null
    and e.starts_at > now();

  if not found then
    raise exception 'This event is not available for RSVP.' using errcode = '42501';
  end if;

  if event_capacity is null then
    return new;
  end if;

  select count(*)::integer
    into occupied_places
  from public.event_rsvps er
  where er.event_id = new.event_id
    and er.status = 'going'
    and er.user_id <> new.user_id;

  if occupied_places >= event_capacity then
    raise exception 'Event capacity has been reached.' using errcode = 'P0001';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_event_rsvp_capacity() from public, anon, authenticated;

drop trigger if exists event_rsvps_capacity_guard on public.event_rsvps;
create trigger event_rsvps_capacity_guard
before insert or update of status on public.event_rsvps
for each row
execute function public.guard_event_rsvp_capacity();

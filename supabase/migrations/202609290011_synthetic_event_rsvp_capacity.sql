-- Count disclosed seed attendees and real RSVPs against the same advertised limit.
create or replace function public.guard_synthetic_event_rsvp_capacity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  event_payload jsonb;
  event_capacity numeric;
  seeded_attendees numeric;
  occupied_places bigint;
  field_name text;
begin
  if new.interaction_type <> 'rsvp' then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('synthetic-event-rsvp:' || new.activity_id::text, 0));

  select activity.payload into event_payload
  from public.beta_synthetic_activities activity
  where activity.id = new.activity_id
    and activity.activity_type = 'event'
    and public.is_visible_beta_synthetic_activity(activity.id, null);

  if not found then
    raise exception 'AI test event is not available for RSVP.' using errcode = '22023';
  end if;

  -- Match the client contract: missing/null/zero capacity is unlimited, while
  -- explicit counts must be non-negative safe integers, not numeric strings.
  foreach field_name in array array['attendees', 'maxAttendees'] loop
    if coalesce(jsonb_typeof(event_payload -> field_name), 'null') not in ('null', 'number') then
      raise exception 'Invalid AI test event capacity.' using errcode = '22023';
    end if;
  end loop;
  seeded_attendees := coalesce((event_payload ->> 'attendees')::numeric, 0);
  event_capacity := coalesce((event_payload ->> 'maxAttendees')::numeric, 0);
  if seeded_attendees < 0 or seeded_attendees > 9007199254740991
    or seeded_attendees <> trunc(seeded_attendees)
    or event_capacity < 0 or event_capacity > 9007199254740991
    or event_capacity <> trunc(event_capacity) then
    raise exception 'Invalid AI test event capacity.' using errcode = '22023';
  end if;

  if event_capacity = 0 then
    return new;
  end if;

  select count(*) into occupied_places
  from public.beta_synthetic_activity_interactions interaction
  where interaction.activity_id = new.activity_id
    and interaction.interaction_type = 'rsvp'
    and interaction.user_id <> new.user_id;

  if seeded_attendees + occupied_places >= event_capacity then
    raise exception 'Event capacity has been reached.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_synthetic_event_rsvp_capacity()
from public, anon, authenticated, service_role;

create trigger synthetic_event_rsvps_capacity_guard
before insert or update on public.beta_synthetic_activity_interactions
for each row execute function public.guard_synthetic_event_rsvp_capacity();

comment on function public.guard_synthetic_event_rsvp_capacity() is
  'Serializes AI event RSVPs and includes disclosed seed attendance in the advertised capacity; does not change cancellation or other interactions.';

create or replace function public.get_event_rsvp_summaries(requested_event_ids uuid[])
returns table (
  event_id uuid,
  going_count bigint,
  current_status text
)
language sql
stable
security definer
set search_path = public
as $$
  with requested as (
    select distinct value as event_id
    from unnest(coalesce(requested_event_ids, '{}'::uuid[])) as value
    limit 100
  ), visible_events as (
    select e.id
    from requested r
    join public.events e on e.id = r.event_id
    where auth.uid() is not null
      and e.deleted_at is null
      and (
        public.is_admin()
        or e.organizer_id = auth.uid()
        or e.status = 'approved'
      )
  )
  select
    visible_events.id as event_id,
    count(event_rsvps.user_id) filter (where event_rsvps.status = 'going') as going_count,
    max(event_rsvps.status) filter (where event_rsvps.user_id = auth.uid()) as current_status
  from visible_events
  left join public.event_rsvps on event_rsvps.event_id = visible_events.id
  group by visible_events.id;
$$;

revoke all on function public.get_event_rsvp_summaries(uuid[]) from public, anon;
grant execute on function public.get_event_rsvp_summaries(uuid[]) to authenticated;

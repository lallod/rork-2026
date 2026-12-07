with active_direct_conversations as (
  select
    c.id as conversation_id,
    min(cm.user_id::text) as user_a_id,
    max(cm.user_id::text) as user_b_id
  from public.conversations c
  join public.conversation_members cm on cm.conversation_id = c.id
  where c.deleted_at is null
  group by c.id
  having count(*) = 2
), duplicate_conversation_pairs as (
  select user_a_id, user_b_id, count(*) as conversation_count
  from active_direct_conversations
  group by user_a_id, user_b_id
  having count(*) > 1
), duplicate_active_match_pairs as (
  select
    least(user_a_id::text, user_b_id::text) as user_a_id,
    greatest(user_a_id::text, user_b_id::text) as user_b_id,
    count(*) as match_count
  from public.matches
  where unmatched_at is null
  group by 1, 2
  having count(*) > 1
), over_capacity_events as (
  select e.id, e.capacity, count(er.user_id) filter (where er.status = 'going') as going_count
  from public.events e
  left join public.event_rsvps er on er.event_id = e.id
  where e.capacity is not null
    and e.deleted_at is null
  group by e.id, e.capacity
  having count(er.user_id) filter (where er.status = 'going') > e.capacity
)
select
  (select count(*) from duplicate_conversation_pairs) as duplicate_conversation_pairs,
  (select count(*) from duplicate_active_match_pairs) as duplicate_active_match_pairs,
  (select count(*) from over_capacity_events) as over_capacity_events;

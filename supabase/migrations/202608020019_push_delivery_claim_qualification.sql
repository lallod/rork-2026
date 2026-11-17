-- Qualify queue columns inside the PL/pgSQL function because output column
-- names are also variables in the function scope.

create or replace function public.service_claim_push_delivery_queue(
  requested_limit integer default 20,
  requested_notification_id uuid default null
)
returns table(queue_id uuid, notification_id uuid, user_id uuid, attempt_count integer)
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.push_delivery_queue as queued
  set status = 'dead_letter',
      dead_lettered_at = coalesce(queued.dead_lettered_at, now()),
      completed_at = coalesce(queued.completed_at, now()),
      claim_expires_at = null,
      last_error = coalesce(queued.last_error, 'Maximum delivery attempts reached'),
      updated_at = now()
  where queued.status in ('pending', 'retry', 'failed')
    and queued.attempt_count >= 5;

  return query
  with candidates as (
    select queue.id
    from public.push_delivery_queue queue
    where (
        (queue.status in ('pending', 'retry', 'failed') and queue.next_attempt_at <= now())
        or (queue.status = 'processing' and queue.claim_expires_at < now())
      )
      and queue.attempt_count < 5
      and (requested_notification_id is null or queue.notification_id = requested_notification_id)
    order by queue.created_at asc
    for update skip locked
    limit least(greatest(coalesce(requested_limit, 20), 1), 50)
  ), claimed as (
    update public.push_delivery_queue queue
    set status = 'processing',
        attempt_count = queue.attempt_count + 1,
        claim_expires_at = now() + interval '2 minutes',
        updated_at = now(),
        last_error = null
    from candidates
    where queue.id = candidates.id
    returning queue.id, queue.notification_id, queue.user_id, queue.attempt_count
  )
  select claimed.id, claimed.notification_id, claimed.user_id, claimed.attempt_count
  from claimed;
end;
$$;

revoke all on function public.service_claim_push_delivery_queue(integer, uuid) from public, anon, authenticated;
grant execute on function public.service_claim_push_delivery_queue(integer, uuid) to service_role;

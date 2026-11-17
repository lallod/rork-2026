-- Durable push queue and delivery audit. Notification inserts enqueue work, while
-- the Edge Function claims and sends rows without exposing device tokens to admin.

create table if not exists public.push_delivery_queue (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null unique references public.notifications(id) on delete cascade,
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'processing', 'sent', 'failed', 'skipped')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  next_attempt_at timestamptz not null default now(),
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at timestamptz
);

create index if not exists push_delivery_queue_ready_idx
  on public.push_delivery_queue(status, next_attempt_at, created_at);

create table if not exists public.push_delivery_attempts (
  id bigint generated always as identity primary key,
  queue_id uuid not null references public.push_delivery_queue(id) on delete cascade,
  notification_id uuid not null references public.notifications(id) on delete cascade,
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  device_id uuid references public.push_devices(id) on delete set null,
  status text not null check (status in ('sent', 'failed', 'skipped')),
  provider_ticket_id text,
  error_code text,
  error_message text,
  attempted_at timestamptz not null default now()
);

create index if not exists push_delivery_attempts_notification_idx
  on public.push_delivery_attempts(notification_id, attempted_at desc);

alter table public.push_delivery_queue enable row level security;
alter table public.push_delivery_attempts enable row level security;

revoke all on table public.push_delivery_queue from public, anon, authenticated;
revoke all on table public.push_delivery_attempts from public, anon, authenticated;
grant select on table public.push_delivery_queue to authenticated;
grant select on table public.push_delivery_attempts to authenticated;
grant all on table public.push_delivery_queue to service_role;
grant all on table public.push_delivery_attempts to service_role;

drop policy if exists "push_delivery_queue_admin_read" on public.push_delivery_queue;
create policy "push_delivery_queue_admin_read" on public.push_delivery_queue
for select using (public.is_admin());

drop policy if exists "push_delivery_attempts_admin_read" on public.push_delivery_attempts;
create policy "push_delivery_attempts_admin_read" on public.push_delivery_attempts
for select using (public.is_admin());

create or replace function public.queue_real_notification_push()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  push_preference text;
begin
  if new.deleted_at is not null or not public.is_real_active_profile(new.user_id) then
    return new;
  end if;

  select lower(coalesce(settings.notification_preferences ->> 'Push', 'true'))
    into push_preference
  from public.user_settings settings
  where settings.user_id = new.user_id;

  if coalesce(push_preference, 'true') in ('false', '0', 'off', 'no') then
    return new;
  end if;

  if exists (
    select 1 from public.push_devices device
    where device.user_id = new.user_id and device.disabled_at is null
  ) then
    insert into public.push_delivery_queue(notification_id, user_id)
    values (new.id, new.user_id)
    on conflict (notification_id) do nothing;
  end if;

  return new;
end;
$$;

drop trigger if exists notifications_queue_push_delivery on public.notifications;
create trigger notifications_queue_push_delivery
after insert on public.notifications
for each row execute function public.queue_real_notification_push();

create or replace function public.service_claim_push_delivery_queue(
  requested_limit integer default 20,
  requested_notification_id uuid default null
)
returns table(queue_id uuid, notification_id uuid, user_id uuid, attempt_count integer)
language sql
security definer
set search_path = public
as $$
  with candidates as (
    select queue.id
    from public.push_delivery_queue queue
    where queue.status in ('pending', 'failed')
      and queue.next_attempt_at <= now()
      and queue.attempt_count < 5
      and (requested_notification_id is null or queue.notification_id = requested_notification_id)
    order by queue.created_at asc
    for update skip locked
    limit least(greatest(coalesce(requested_limit, 20), 1), 50)
  ), claimed as (
    update public.push_delivery_queue queue
    set status = 'processing',
        attempt_count = queue.attempt_count + 1,
        updated_at = now(),
        last_error = null
    from candidates
    where queue.id = candidates.id
    returning queue.id, queue.notification_id, queue.user_id, queue.attempt_count
  )
  select claimed.id, claimed.notification_id, claimed.user_id, claimed.attempt_count
  from claimed;
$$;

revoke all on function public.service_claim_push_delivery_queue(integer, uuid) from public, anon, authenticated;
grant execute on function public.service_claim_push_delivery_queue(integer, uuid) to service_role;

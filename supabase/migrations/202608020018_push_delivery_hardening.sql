-- Production push delivery remains fail-closed until both the database feature
-- flag and the Edge Function environment switch are explicitly enabled.

alter table public.push_devices
  add column if not exists installation_id text,
  add column if not exists device_name text,
  add column if not exists app_version text,
  add column if not exists project_id text,
  add column if not exists permission_status text not null default 'granted',
  add column if not exists last_seen_at timestamptz not null default now();

alter table public.push_devices
  drop constraint if exists push_devices_permission_status_check;
alter table public.push_devices
  add constraint push_devices_permission_status_check
  check (permission_status in ('granted', 'provisional', 'denied', 'unknown'));

create unique index if not exists push_devices_installation_id_key
  on public.push_devices(installation_id)
  where installation_id is not null and disabled_at is null;

create index if not exists push_devices_active_last_seen_idx
  on public.push_devices(disabled_at, last_seen_at desc);

alter table public.push_delivery_queue
  add column if not exists claim_expires_at timestamptz,
  add column if not exists completed_at timestamptz,
  add column if not exists dead_lettered_at timestamptz;

alter table public.push_delivery_queue
  drop constraint if exists push_delivery_queue_status_check;
alter table public.push_delivery_queue
  add constraint push_delivery_queue_status_check
  check (status in ('pending', 'processing', 'awaiting_receipt', 'retry', 'sent', 'failed', 'skipped', 'dead_letter'));

alter table public.push_delivery_attempts
  add column if not exists retryable boolean not null default false,
  add column if not exists receipt_status text,
  add column if not exists receipt_error_code text,
  add column if not exists receipt_error_message text,
  add column if not exists receipt_checked_at timestamptz,
  add column if not exists receipt_attempt_count integer not null default 0,
  add column if not exists receipt_claimed_at timestamptz,
  add column if not exists receipt_claim_expires_at timestamptz;

alter table public.push_delivery_attempts
  drop constraint if exists push_delivery_attempts_status_check;
alter table public.push_delivery_attempts
  add constraint push_delivery_attempts_status_check
  check (status in ('accepted', 'delivered', 'sent', 'failed', 'skipped'));

alter table public.push_delivery_attempts
  drop constraint if exists push_delivery_attempts_receipt_status_check;
alter table public.push_delivery_attempts
  add constraint push_delivery_attempts_receipt_status_check
  check (receipt_status is null or receipt_status in ('ok', 'error', 'expired'));

create unique index if not exists push_delivery_attempts_provider_ticket_key
  on public.push_delivery_attempts(provider_ticket_id)
  where provider_ticket_id is not null;

create index if not exists push_delivery_attempts_receipt_ready_idx
  on public.push_delivery_attempts(status, attempted_at, receipt_checked_at)
  where provider_ticket_id is not null;

create or replace function public.register_push_device(
  push_token text,
  push_platform text default null,
  push_installation_id text default null,
  push_device_name text default null,
  push_app_version text default null,
  push_project_id text default null,
  push_permission_status text default 'granted'
)
returns table(token_preview text, updated_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  normalized_token text := trim(coalesce(push_token, ''));
  normalized_installation_id text := nullif(trim(coalesce(push_installation_id, '')), '');
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;

  if normalized_token !~ '^(ExponentPushToken|ExpoPushToken)\[[^]]+\]$' then
    raise exception 'Invalid Expo push token';
  end if;

  if normalized_installation_id is null or length(normalized_installation_id) > 120 then
    raise exception 'A valid installation id is required';
  end if;

  if not public.is_real_active_profile(current_user_id) then
    raise exception 'Push registration requires an active real profile';
  end if;

  update public.push_devices
  set disabled_at = coalesce(disabled_at, now()),
      updated_at = now()
  where installation_id = normalized_installation_id
    and expo_push_token <> normalized_token
    and disabled_at is null;

  insert into public.push_devices(
    user_id,
    expo_push_token,
    platform,
    installation_id,
    device_name,
    app_version,
    project_id,
    permission_status,
    last_seen_at,
    disabled_at,
    updated_at
  ) values (
    current_user_id,
    normalized_token,
    left(nullif(trim(coalesce(push_platform, '')), ''), 32),
    normalized_installation_id,
    left(nullif(trim(coalesce(push_device_name, '')), ''), 120),
    left(nullif(trim(coalesce(push_app_version, '')), ''), 40),
    left(nullif(trim(coalesce(push_project_id, '')), ''), 80),
    case when lower(coalesce(push_permission_status, '')) in ('granted', 'provisional', 'denied', 'unknown')
      then lower(push_permission_status) else 'unknown' end,
    now(),
    null,
    now()
  )
  on conflict (expo_push_token) do update set
    user_id = excluded.user_id,
    platform = excluded.platform,
    installation_id = excluded.installation_id,
    device_name = excluded.device_name,
    app_version = excluded.app_version,
    project_id = excluded.project_id,
    permission_status = excluded.permission_status,
    last_seen_at = now(),
    disabled_at = null,
    updated_at = now();

  return query
  select left(normalized_token, 16) || '...' || right(normalized_token, 6), now();
end;
$$;

revoke all on function public.register_push_device(text, text, text, text, text, text, text) from public, anon;
grant execute on function public.register_push_device(text, text, text, text, text, text, text) to authenticated;

create or replace function public.disable_push_device(
  push_token text default null,
  push_installation_id text default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  affected integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  update public.push_devices
  set disabled_at = coalesce(disabled_at, now()),
      updated_at = now()
  where user_id = auth.uid()
    and disabled_at is null
    and (
      (nullif(trim(coalesce(push_token, '')), '') is not null and expo_push_token = trim(push_token))
      or (nullif(trim(coalesce(push_installation_id, '')), '') is not null and installation_id = trim(push_installation_id))
    );

  get diagnostics affected = row_count;
  return affected > 0;
end;
$$;

revoke all on function public.disable_push_device(text, text) from public, anon;
grant execute on function public.disable_push_device(text, text) to authenticated;

create or replace function public.queue_real_notification_push()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  push_preference text;
  delivery_enabled boolean := false;
begin
  select enabled
  into delivery_enabled
  from public.feature_flags
  where key = 'push_delivery_enabled'
    and coalesce(metadata->>'production_ready', '') = 'true';

  if coalesce(delivery_enabled, false) = false
    or new.deleted_at is not null
    or not public.is_real_active_profile(new.user_id) then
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
    where device.user_id = new.user_id
      and device.disabled_at is null
      and device.permission_status in ('granted', 'provisional')
  ) then
    insert into public.push_delivery_queue(notification_id, user_id)
    values (new.id, new.user_id)
    on conflict (notification_id) do nothing;
  end if;

  return new;
end;
$$;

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
  update public.push_delivery_queue
  set status = 'dead_letter',
      dead_lettered_at = coalesce(dead_lettered_at, now()),
      completed_at = coalesce(completed_at, now()),
      claim_expires_at = null,
      last_error = coalesce(last_error, 'Maximum delivery attempts reached'),
      updated_at = now()
  where status in ('pending', 'retry', 'failed')
    and attempt_count >= 5;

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

create or replace function public.service_claim_push_receipts(requested_limit integer default 500)
returns table(attempt_id bigint, queue_id uuid, device_id uuid, provider_ticket_id text, attempted_at timestamptz, receipt_attempt_count integer)
language sql
security definer
set search_path = public
as $$
  with candidates as (
    select attempt.id
    from public.push_delivery_attempts attempt
    where attempt.status in ('accepted', 'sent')
      and attempt.provider_ticket_id is not null
      and attempt.receipt_checked_at is null
      and attempt.attempted_at <= now() - interval '15 minutes'
      and (attempt.receipt_claim_expires_at is null or attempt.receipt_claim_expires_at < now())
    order by attempt.attempted_at asc
    for update skip locked
    limit least(greatest(coalesce(requested_limit, 500), 1), 1000)
  ), claimed as (
    update public.push_delivery_attempts attempt
    set receipt_claimed_at = now(),
        receipt_claim_expires_at = now() + interval '2 minutes',
        receipt_attempt_count = attempt.receipt_attempt_count + 1
    from candidates
    where attempt.id = candidates.id
    returning attempt.id, attempt.queue_id, attempt.device_id, attempt.provider_ticket_id, attempt.attempted_at, attempt.receipt_attempt_count
  )
  select claimed.id, claimed.queue_id, claimed.device_id, claimed.provider_ticket_id, claimed.attempted_at, claimed.receipt_attempt_count
  from claimed;
$$;

revoke all on function public.service_claim_push_receipts(integer) from public, anon, authenticated;
grant execute on function public.service_claim_push_receipts(integer) to service_role;

create or replace view public.admin_push_delivery_health
with (security_invoker = true)
as
select
  queue.id,
  queue.notification_id,
  queue.user_id,
  profile.display_name as user_display_name,
  profile.email as user_email,
  queue.status,
  queue.attempt_count,
  queue.next_attempt_at,
  queue.last_error,
  queue.created_at,
  queue.updated_at,
  queue.sent_at,
  queue.completed_at,
  queue.dead_lettered_at,
  coalesce(attempts.accepted_count, 0) as accepted_count,
  coalesce(attempts.delivered_count, 0) as delivered_count,
  coalesce(attempts.failed_count, 0) as failed_count,
  coalesce(attempts.pending_receipt_count, 0) as pending_receipt_count,
  attempts.latest_error_code,
  attempts.latest_error_message
from public.push_delivery_queue queue
left join public.profiles profile on profile.user_id = queue.user_id
left join lateral (
  select
    count(*) filter (where attempt.status in ('accepted', 'sent')) as accepted_count,
    count(*) filter (where attempt.status = 'delivered') as delivered_count,
    count(*) filter (where attempt.status = 'failed') as failed_count,
    count(*) filter (where attempt.status in ('accepted', 'sent') and attempt.receipt_checked_at is null) as pending_receipt_count,
    (array_agg(coalesce(attempt.receipt_error_code, attempt.error_code) order by attempt.attempted_at desc)
      filter (where coalesce(attempt.receipt_error_code, attempt.error_code) is not null))[1] as latest_error_code,
    (array_agg(coalesce(attempt.receipt_error_message, attempt.error_message) order by attempt.attempted_at desc)
      filter (where coalesce(attempt.receipt_error_message, attempt.error_message) is not null))[1] as latest_error_message
  from public.push_delivery_attempts attempt
  where attempt.queue_id = queue.id
) attempts on true;

revoke all on public.admin_push_delivery_health from public, anon;
grant select on public.admin_push_delivery_health to authenticated;

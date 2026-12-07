-- Local candidate only. Not a migration or approval to install/enable monitoring.
create table public.operation_alert_deliveries (
  environment text not null check (environment in ('staging', 'test')),
  operation_key text not null check (operation_key = 'account_deletion_worker'),
  alert_code text not null check (alert_code in (
    'observation_invalid', 'job_failed', 'job_stalled', 'worker_failed',
    'heartbeat_missing', 'heartbeat_stale', 'queue_due'
  )),
  event_id uuid not null unique,
  delivery_status text not null check (delivery_status in ('reserved', 'accepted', 'not_accepted', 'uncertain')),
  reserved_at timestamptz not null,
  resolved_at timestamptz,
  due_count integer,
  failed_count integer,
  stalled_count integer,
  primary key (environment, operation_key, alert_code),
  check (
    (alert_code = 'observation_invalid' and due_count is null and failed_count is null and stalled_count is null)
    or (alert_code <> 'observation_invalid'
      and due_count is not null and due_count between 0 and 1000000
      and failed_count is not null and failed_count between 0 and 1000000
      and stalled_count is not null and stalled_count between 0 and 1000000)
  ),
  check ((delivery_status = 'reserved' and resolved_at is null)
    or (delivery_status <> 'reserved' and resolved_at is not null and resolved_at >= reserved_at))
);

alter table public.operation_alert_deliveries enable row level security;
revoke all on public.operation_alert_deliveries from public, anon, authenticated, service_role;

create function public.c05_assert_alert_candidate_target()
returns void
language plpgsql security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service role required';
  end if;
  if (select count(*) from c01_integration_assurance.target) <> 1
    or not exists (
      select 1 from c01_integration_assurance.target
      where project_ref = 'jajzwkfwuoxkvisvznet' and environment = 'staging'
    ) then
    raise exception 'Explicit staging target required';
  end if;
end;
$$;

create function public.service_reserve_operation_alert(
  target_environment text,
  target_alert_code text,
  due_count integer,
  failed_count integer,
  stalled_count integer
)
returns jsonb
language plpgsql security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  delivery public.operation_alert_deliveries%rowtype;
  proposed_event uuid := gen_random_uuid();
  current_timepoint timestamptz := clock_timestamp();
begin
  perform public.c05_assert_alert_candidate_target();
  if target_environment is null or target_environment not in ('staging', 'test')
    or target_alert_code is null or target_alert_code not in (
      'observation_invalid', 'job_failed', 'job_stalled', 'worker_failed',
      'heartbeat_missing', 'heartbeat_stale', 'queue_due'
    ) then
    raise exception 'Invalid alert category or environment';
  end if;
  if target_alert_code = 'observation_invalid' then
    if due_count is not null or failed_count is not null or stalled_count is not null then
      raise exception 'Invalid observation must not include counts';
    end if;
  elsif due_count is null or failed_count is null or stalled_count is null
    or due_count not between 0 and 1000000 or failed_count not between 0 and 1000000
    or stalled_count not between 0 and 1000000 then
    raise exception 'Invalid alert counts';
  end if;

  -- The unique key serializes first reservations; the row lock serializes later claims.
  insert into public.operation_alert_deliveries as d (
    environment, operation_key, alert_code, event_id, delivery_status, reserved_at,
    due_count, failed_count, stalled_count
  ) values (
    target_environment, 'account_deletion_worker', target_alert_code, proposed_event,
    'reserved', current_timepoint, due_count, failed_count, stalled_count
  ) on conflict (environment, operation_key, alert_code) do nothing;

  select * into strict delivery from public.operation_alert_deliveries d
  where d.environment = target_environment and d.operation_key = 'account_deletion_worker'
    and d.alert_code = target_alert_code for update;
  current_timepoint := clock_timestamp();

  if delivery.event_id <> proposed_event then
    -- An interrupted send is ambiguous. Never steal it or auto-retry on a timer.
    if delivery.delivery_status in ('reserved', 'uncertain') then
      return jsonb_build_object('send', false, 'reason', 'delivery_unconfirmed');
    end if;
    if delivery.resolved_at > current_timepoint or delivery.reserved_at > current_timepoint then
      return jsonb_build_object('send', false, 'reason', 'clock_invalid');
    end if;
    if delivery.delivery_status = 'accepted'
      and current_timepoint < delivery.resolved_at + interval '1 hour' then
      return jsonb_build_object('send', false, 'reason', 'cooldown');
    end if;
    if delivery.delivery_status = 'not_accepted'
      and current_timepoint < delivery.resolved_at + interval '5 minutes' then
      return jsonb_build_object('send', false, 'reason', 'rejection_backoff');
    end if;
    update public.operation_alert_deliveries d set
      event_id = proposed_event, delivery_status = 'reserved', reserved_at = current_timepoint,
      resolved_at = null, due_count = service_reserve_operation_alert.due_count,
      failed_count = service_reserve_operation_alert.failed_count,
      stalled_count = service_reserve_operation_alert.stalled_count
    where d.environment = target_environment and d.operation_key = 'account_deletion_worker'
      and d.alert_code = target_alert_code
    returning * into delivery;
  end if;
  return jsonb_build_object(
    'send', true, 'reason', 'reserved', 'eventId', replace(delivery.event_id::text, '-', ''),
    'environment', delivery.environment, 'operation', delivery.operation_key, 'code', delivery.alert_code,
    'reservedAt', delivery.reserved_at, 'counts', case when target_alert_code = 'observation_invalid'
      then null else jsonb_build_object('due', delivery.due_count, 'failed', delivery.failed_count,
        'staleProcessing', delivery.stalled_count) end
  );
end;
$$;

create function public.service_resolve_operation_alert(
  target_environment text,
  target_alert_code text,
  target_event_id uuid,
  outcome text
)
returns jsonb
language plpgsql security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  delivery public.operation_alert_deliveries%rowtype;
  current_timepoint timestamptz;
begin
  perform public.c05_assert_alert_candidate_target();
  if target_environment is null or target_environment not in ('staging', 'test')
    or target_alert_code is null or target_alert_code not in (
      'observation_invalid', 'job_failed', 'job_stalled', 'worker_failed',
      'heartbeat_missing', 'heartbeat_stale', 'queue_due'
    ) or target_event_id is null or outcome is null
    or outcome not in ('accepted', 'not_accepted', 'uncertain') then
    raise exception 'Invalid resolution';
  end if;
  select * into delivery from public.operation_alert_deliveries d
  where d.environment = target_environment and d.operation_key = 'account_deletion_worker'
    and d.alert_code = target_alert_code for update;
  if not found or delivery.event_id <> target_event_id then
    return jsonb_build_object('recorded', false, 'reason', 'stale_or_missing_event');
  end if;
  if delivery.delivery_status = outcome then
    return jsonb_build_object('recorded', true, 'reason', 'already_recorded');
  end if;
  if delivery.delivery_status in ('accepted', 'not_accepted') then
    raise exception 'Terminal outcome cannot be overwritten';
  end if;
  current_timepoint := clock_timestamp();
  if current_timepoint < delivery.reserved_at then
    raise exception 'Invalid resolution clock';
  end if;
  update public.operation_alert_deliveries d
  set delivery_status = outcome, resolved_at = current_timepoint
  where d.environment = target_environment and d.operation_key = 'account_deletion_worker'
    and d.alert_code = target_alert_code;
  return jsonb_build_object('recorded', true, 'reason', 'recorded');
end;
$$;

revoke all on function public.c05_assert_alert_candidate_target() from public, anon, authenticated, service_role;
revoke all on function public.service_reserve_operation_alert(text,text,integer,integer,integer) from public, anon, authenticated, service_role;
revoke all on function public.service_resolve_operation_alert(text,text,uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.service_reserve_operation_alert(text,text,integer,integer,integer) to service_role;
grant execute on function public.service_resolve_operation_alert(text,text,uuid,text) to service_role;

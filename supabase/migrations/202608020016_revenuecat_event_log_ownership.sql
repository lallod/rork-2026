-- Keep RevenueCat event logging inside the ordered wrapper. The older
-- provider-neutral recorder receives no event identifiers, avoiding its legacy
-- parameter/column collision while preserving one atomic transaction.

create or replace function public.service_record_revenuecat_transaction(
  target_user_id uuid,
  store_provider text,
  store_product_id text,
  store_transaction_id text,
  store_original_transaction_id text,
  transaction_status text,
  transaction_amount_cents integer default null,
  transaction_currency text default null,
  transaction_purchased_at timestamptz default now(),
  transaction_expires_at timestamptz default null,
  transaction_environment text default 'production',
  transaction_auto_renews boolean default null,
  provider_event_id text default null,
  provider_event_type text default null,
  provider_metadata jsonb default '{}'::jsonb,
  provider_event_timestamp_ms bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_variable
declare
  normalized_provider text := lower(trim(coalesce(store_provider, '')));
  latest_event_timestamp_ms bigint;
  recorded_result jsonb;
  normalized_metadata jsonb;
begin
  if nullif(trim(coalesce(provider_event_id, '')), '') is null
    or nullif(trim(coalesce(provider_event_type, '')), '') is null
    or provider_event_timestamp_ms is null
    or provider_event_timestamp_ms <= 0 then
    raise exception 'Verified provider event identity and timestamp are required.' using errcode = '22023';
  end if;

  normalized_metadata := coalesce(provider_metadata, '{}'::jsonb) || jsonb_build_object(
    'revenuecat_event_timestamp_ms', provider_event_timestamp_ms,
    'original_transaction_id', store_original_transaction_id
  );

  perform pg_advisory_xact_lock(
    hashtextextended(normalized_provider || ':' || coalesce(store_original_transaction_id, ''), 0)
  );

  if exists (
    select 1
    from public.payment_events existing_event
    where existing_event.provider = normalized_provider
      and existing_event.provider_event_id = provider_event_id
      and existing_event.processed_at is not null
  ) then
    return jsonb_build_object(
      'duplicate', true,
      'provider', normalized_provider,
      'eventId', provider_event_id,
      'eventType', provider_event_type
    );
  end if;

  select max((existing_event.payload ->> 'revenuecat_event_timestamp_ms')::bigint)
  into latest_event_timestamp_ms
  from public.payment_events existing_event
  where existing_event.provider = normalized_provider
    and existing_event.processed_at is not null
    and existing_event.payload ->> 'original_transaction_id' = store_original_transaction_id
    and coalesce(existing_event.payload ->> 'revenuecat_event_timestamp_ms', '') ~ '^[0-9]+$';

  if latest_event_timestamp_ms is not null and latest_event_timestamp_ms > provider_event_timestamp_ms then
    insert into public.payment_events(provider, provider_event_id, event_type, payload, processed_at)
    values (
      normalized_provider,
      provider_event_id,
      provider_event_type,
      normalized_metadata || jsonb_build_object(
        'ignored', true,
        'ignored_reason', 'stale_event',
        'newer_event_timestamp_ms', latest_event_timestamp_ms
      ),
      now()
    )
    on conflict (provider, provider_event_id) do update
    set payload = excluded.payload,
        processed_at = coalesce(payment_events.processed_at, excluded.processed_at);

    return jsonb_build_object(
      'ignored', true,
      'reason', 'stale_event',
      'provider', normalized_provider,
      'eventId', provider_event_id,
      'eventType', provider_event_type,
      'newerEventTimestampMs', latest_event_timestamp_ms
    );
  end if;

  recorded_result := public.service_record_store_transaction(
    target_user_id,
    store_provider,
    store_product_id,
    store_transaction_id,
    store_original_transaction_id,
    transaction_status,
    transaction_amount_cents,
    transaction_currency,
    transaction_purchased_at,
    transaction_expires_at,
    transaction_environment,
    transaction_auto_renews,
    null,
    null,
    normalized_metadata
  );

  insert into public.payment_events(provider, provider_event_id, event_type, payload, processed_at)
  values (normalized_provider, provider_event_id, provider_event_type, normalized_metadata, now())
  on conflict (provider, provider_event_id) do update
  set payload = excluded.payload,
      processed_at = coalesce(payment_events.processed_at, excluded.processed_at);

  return recorded_result || jsonb_build_object(
    'duplicate', false,
    'ignored', false,
    'eventId', provider_event_id,
    'eventType', provider_event_type
  );
end;
$$;

revoke all on function public.service_record_revenuecat_transaction(uuid, text, text, text, text, text, integer, text, timestamptz, timestamptz, text, boolean, text, text, jsonb, bigint) from public, anon, authenticated;
grant execute on function public.service_record_revenuecat_transaction(uuid, text, text, text, text, text, integer, text, timestamptz, timestamptz, text, boolean, text, text, jsonb, bigint) to service_role;

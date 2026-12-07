-- Provider-neutral store billing ledger. Apple/Google adapters verify signed
-- provider data before calling the service-only recording function below.

create table if not exists public.store_products (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('apple', 'google')),
  product_id text not null,
  tier text not null check (tier in ('premium', 'gold')),
  billing_period text not null check (billing_period in ('monthly', 'annual')),
  active boolean not null default false,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, product_id)
);

alter table public.payment_transactions
  add column if not exists platform text,
  add column if not exists product_id text,
  add column if not exists original_transaction_id text,
  add column if not exists environment text,
  add column if not exists purchased_at timestamptz,
  add column if not exists expires_at timestamptz,
  add column if not exists refunded_at timestamptz,
  add column if not exists revoked_at timestamptz;

create index if not exists payment_transactions_provider_reference_idx
  on public.payment_transactions(provider, provider_reference)
  where provider_reference is not null;

create table if not exists public.subscription_entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  provider text not null check (provider in ('apple', 'google')),
  product_id text not null,
  original_transaction_id text not null,
  tier text not null check (tier in ('premium', 'gold')),
  status text not null check (status in ('pending', 'active', 'grace', 'billing_retry', 'cancelled', 'expired', 'refunded', 'revoked')),
  starts_at timestamptz,
  expires_at timestamptz,
  auto_renews boolean,
  environment text not null default 'production' check (environment in ('sandbox', 'production')),
  last_verified_at timestamptz not null default now(),
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, original_transaction_id)
);

create index if not exists subscription_entitlements_user_status_idx
  on public.subscription_entitlements(user_id, status, expires_at desc);

create table if not exists public.payment_receipts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(user_id) on delete set null,
  transaction_id uuid references public.payment_transactions(id) on delete set null,
  receipt_number text not null unique,
  document_type text not null check (document_type in ('payment_record', 'refund_record', 'order_confirmation', 'payout_statement')),
  provider text not null,
  platform text,
  provider_order_id text,
  product_id text,
  status text not null default 'issued' check (status in ('issued', 'void', 'refunded')),
  amount_cents integer check (amount_cents is null or amount_cents >= 0),
  tax_cents integer check (tax_cents is null or tax_cents >= 0),
  currency text,
  external_receipt_url text,
  issued_at timestamptz not null default now(),
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(),
  unique (transaction_id, document_type)
);

create index if not exists payment_receipts_user_issued_idx
  on public.payment_receipts(user_id, issued_at desc);

alter table public.store_products enable row level security;
alter table public.subscription_entitlements enable row level security;
alter table public.payment_receipts enable row level security;

drop policy if exists "store_products_read_active_or_admin" on public.store_products;
create policy "store_products_read_active_or_admin" on public.store_products
for select using (active or public.is_admin());

drop policy if exists "subscription_entitlements_read_own_or_admin" on public.subscription_entitlements;
create policy "subscription_entitlements_read_own_or_admin" on public.subscription_entitlements
for select using (user_id = (select auth.uid()) or public.is_admin());

drop policy if exists "payment_receipts_read_own_or_admin" on public.payment_receipts;
create policy "payment_receipts_read_own_or_admin" on public.payment_receipts
for select using (user_id = (select auth.uid()) or public.is_admin());

revoke insert, update, delete on table public.store_products from anon, authenticated;
revoke insert, update, delete on table public.subscription_entitlements from anon, authenticated;
revoke insert, update, delete on table public.payment_receipts from anon, authenticated;
grant select on table public.store_products to authenticated;
grant select on table public.subscription_entitlements to authenticated;
grant select on table public.payment_receipts to authenticated;
grant all on table public.store_products to service_role;
grant all on table public.subscription_entitlements to service_role;
grant all on table public.payment_receipts to service_role;

create or replace function public.service_record_store_transaction(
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
  provider_metadata jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  normalized_provider text := lower(trim(coalesce(store_provider, '')));
  normalized_status text := lower(trim(coalesce(transaction_status, '')));
  normalized_environment text := lower(trim(coalesce(transaction_environment, 'production')));
  product public.store_products%rowtype;
  payment public.payment_transactions%rowtype;
  entitlement_status text;
  membership_status text;
  receipt_type text;
  receipt_id uuid;
begin
  if not public.is_real_active_profile(target_user_id) then
    raise exception 'Store transaction requires an active real profile.' using errcode = '22023';
  end if;
  if normalized_provider not in ('apple', 'google') then
    raise exception 'Unsupported store provider.' using errcode = '22023';
  end if;
  if nullif(trim(store_transaction_id), '') is null or nullif(trim(store_original_transaction_id), '') is null then
    raise exception 'Store transaction identifiers are required.' using errcode = '22023';
  end if;
  if normalized_environment not in ('sandbox', 'production') then
    raise exception 'Unsupported store transaction environment.' using errcode = '22023';
  end if;
  if normalized_status not in ('pending', 'succeeded', 'grace', 'billing_retry', 'cancelled', 'expired', 'refunded', 'revoked') then
    raise exception 'Unsupported store transaction status.' using errcode = '22023';
  end if;

  select * into product
  from public.store_products configured_product
  where configured_product.provider = normalized_provider
    and configured_product.product_id = store_product_id
    and configured_product.active = true;
  if product.id is null then
    raise exception 'Store product is not active or configured.' using errcode = '22023';
  end if;

  select * into payment
  from public.payment_transactions existing_payment
  where existing_payment.provider = normalized_provider
    and existing_payment.provider_reference = store_transaction_id
  order by existing_payment.created_at asc
  limit 1;

  if payment.id is null then
    insert into public.payment_transactions(
      user_id, provider, provider_reference, purpose, status, amount_cents, currency,
      platform, product_id, original_transaction_id, environment, purchased_at,
      expires_at, refunded_at, revoked_at, metadata
    ) values (
      target_user_id, normalized_provider, store_transaction_id, 'membership_subscription', normalized_status,
      transaction_amount_cents, upper(nullif(trim(transaction_currency), '')), normalized_provider,
      store_product_id, store_original_transaction_id, normalized_environment, transaction_purchased_at,
      transaction_expires_at,
      case when normalized_status = 'refunded' then now() else null end,
      case when normalized_status = 'revoked' then now() else null end,
      coalesce(provider_metadata, '{}'::jsonb)
    ) returning * into payment;
  else
    if payment.user_id is distinct from target_user_id
      or payment.product_id is distinct from store_product_id
      or payment.original_transaction_id is distinct from store_original_transaction_id then
      raise exception 'Store transaction identity does not match the existing payment record.' using errcode = '23505';
    end if;

    update public.payment_transactions
    set status = normalized_status,
        amount_cents = coalesce(transaction_amount_cents, amount_cents),
        currency = coalesce(upper(nullif(trim(transaction_currency), '')), currency),
        purchased_at = coalesce(transaction_purchased_at, purchased_at),
        expires_at = transaction_expires_at,
        refunded_at = case when normalized_status = 'refunded' then coalesce(refunded_at, now()) else refunded_at end,
        revoked_at = case when normalized_status = 'revoked' then coalesce(revoked_at, now()) else revoked_at end,
        metadata = metadata || coalesce(provider_metadata, '{}'::jsonb),
        updated_at = now()
    where id = payment.id
    returning * into payment;
  end if;

  entitlement_status := case normalized_status
    when 'succeeded' then 'active'
    else normalized_status
  end;

  insert into public.subscription_entitlements(
    user_id, provider, product_id, original_transaction_id, tier, status,
    starts_at, expires_at, auto_renews, environment, last_verified_at, metadata
  ) values (
    target_user_id, normalized_provider, store_product_id, store_original_transaction_id,
    product.tier, entitlement_status, transaction_purchased_at, transaction_expires_at,
    transaction_auto_renews, normalized_environment, now(), coalesce(provider_metadata, '{}'::jsonb)
  )
  on conflict (provider, original_transaction_id) do update
  set user_id = excluded.user_id,
      product_id = excluded.product_id,
      tier = excluded.tier,
      status = excluded.status,
      starts_at = coalesce(excluded.starts_at, subscription_entitlements.starts_at),
      expires_at = excluded.expires_at,
      auto_renews = excluded.auto_renews,
      environment = excluded.environment,
      last_verified_at = now(),
      metadata = subscription_entitlements.metadata || excluded.metadata,
      updated_at = now();

  membership_status := case
    when entitlement_status in ('active', 'grace', 'billing_retry') then 'active'
    when entitlement_status = 'cancelled' and transaction_expires_at > now() then 'cancelled'
    else 'inactive'
  end;

  insert into public.memberships(user_id, tier, status, provider, provider_customer_id, current_period_end, updated_at)
  values (target_user_id, product.tier, membership_status, normalized_provider, store_original_transaction_id, transaction_expires_at, now())
  on conflict (user_id) do update
  set tier = excluded.tier,
      status = excluded.status,
      provider = excluded.provider,
      provider_customer_id = excluded.provider_customer_id,
      current_period_end = excluded.current_period_end,
      updated_at = now();

  if provider_event_id is not null and provider_event_type is not null then
    insert into public.payment_events(provider, provider_event_id, event_type, payload, processed_at)
    values (normalized_provider, provider_event_id, provider_event_type, coalesce(provider_metadata, '{}'::jsonb), now())
    on conflict (provider, provider_event_id) do update
    set processed_at = coalesce(payment_events.processed_at, now());
  end if;

  if normalized_status in ('succeeded', 'refunded') then
    receipt_type := case when normalized_status = 'refunded' then 'refund_record' else 'payment_record' end;
    insert into public.payment_receipts(
      user_id, transaction_id, receipt_number, document_type, provider, platform,
      provider_order_id, product_id, status, amount_cents, currency, metadata
    ) values (
      target_user_id,
      payment.id,
      'KL-' || to_char(now(), 'YYYYMM') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)),
      receipt_type,
      normalized_provider,
      normalized_provider,
      store_transaction_id,
      store_product_id,
      case when normalized_status = 'refunded' then 'refunded' else 'issued' end,
      transaction_amount_cents,
      upper(nullif(trim(transaction_currency), '')),
      jsonb_build_object('provider_receipt_managed_by_store', true, 'environment', normalized_environment)
    )
    on conflict (transaction_id, document_type) do update
    set status = excluded.status,
        amount_cents = coalesce(excluded.amount_cents, payment_receipts.amount_cents),
        currency = coalesce(excluded.currency, payment_receipts.currency),
        metadata = payment_receipts.metadata || excluded.metadata
    returning id into receipt_id;
  end if;

  return jsonb_build_object(
    'paymentId', payment.id,
    'receiptId', receipt_id,
    'userId', target_user_id,
    'plan', product.tier,
    'status', membership_status,
    'renewsAt', transaction_expires_at,
    'provider', normalized_provider
  );
end;
$$;

revoke all on function public.service_record_store_transaction(uuid, text, text, text, text, text, integer, text, timestamptz, timestamptz, text, boolean, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.service_record_store_transaction(uuid, text, text, text, text, text, integer, text, timestamptz, timestamptz, text, boolean, text, text, jsonb) to service_role;

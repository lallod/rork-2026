create table if not exists public.release_provider_settings (
  environment text primary key default 'production' check (environment = 'production'),
  google_status text not null default 'not_started' check (google_status in ('not_started', 'in_progress', 'configured', 'verified', 'blocked')),
  google_web_client_id text,
  google_ios_client_id text,
  google_android_client_id text,
  google_supabase_provider_configured boolean not null default false,
  apple_status text not null default 'not_started' check (apple_status in ('not_started', 'in_progress', 'configured', 'verified', 'blocked')),
  apple_services_id text,
  apple_team_id text,
  apple_key_id text,
  apple_supabase_provider_configured boolean not null default false,
  payment_status text not null default 'not_started' check (payment_status in ('not_started', 'in_progress', 'configured', 'verified', 'blocked')),
  payment_provider text not null default 'revenuecat' check (payment_provider = 'revenuecat'),
  revenuecat_ios_public_api_key text,
  revenuecat_android_public_api_key text,
  revenuecat_offering_id text not null default 'default',
  revenuecat_premium_product_id text,
  revenuecat_gold_product_id text,
  revenuecat_premium_entitlement_id text not null default 'premium',
  revenuecat_gold_entitlement_id text not null default 'gold',
  store_products_configured boolean not null default false,
  payment_webhook_secret_configured boolean not null default false,
  receipt_lifecycle_verified boolean not null default false,
  notes text not null default '',
  updated_by uuid references public.profiles(user_id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (google_web_client_id is null or char_length(google_web_client_id) <= 500),
  check (google_ios_client_id is null or char_length(google_ios_client_id) <= 500),
  check (google_android_client_id is null or char_length(google_android_client_id) <= 500),
  check (apple_services_id is null or char_length(apple_services_id) <= 255),
  check (apple_team_id is null or apple_team_id ~ '^[A-Za-z0-9]{5,20}$'),
  check (apple_key_id is null or apple_key_id ~ '^[A-Za-z0-9]{5,20}$'),
  check (char_length(notes) <= 4000)
);

alter table public.release_provider_settings enable row level security;

drop policy if exists "release_provider_settings_admin_read" on public.release_provider_settings;
create policy "release_provider_settings_admin_read" on public.release_provider_settings
for select using (public.is_admin());

revoke all on table public.release_provider_settings from public, anon, authenticated;
grant select on table public.release_provider_settings to authenticated;
grant all on table public.release_provider_settings to service_role;

drop trigger if exists touch_release_provider_settings_updated_at on public.release_provider_settings;
create trigger touch_release_provider_settings_updated_at
before update on public.release_provider_settings
for each row execute function public.touch_updated_at();

insert into public.release_provider_settings (environment)
values ('production')
on conflict (environment) do nothing;

create or replace function public.admin_update_release_provider_settings(payload jsonb)
returns public.release_provider_settings
language plpgsql
security definer
set search_path = public
as $$
declare
  current_row public.release_provider_settings;
  next_row public.release_provider_settings;
  allowed_fields constant text[] := array[
    'google_status', 'google_web_client_id', 'google_ios_client_id', 'google_android_client_id',
    'google_supabase_provider_configured', 'apple_status', 'apple_services_id', 'apple_team_id',
    'apple_key_id', 'apple_supabase_provider_configured', 'payment_status', 'payment_provider',
    'revenuecat_ios_public_api_key', 'revenuecat_android_public_api_key', 'revenuecat_offering_id',
    'revenuecat_premium_product_id', 'revenuecat_gold_product_id', 'revenuecat_premium_entitlement_id',
    'revenuecat_gold_entitlement_id', 'store_products_configured', 'payment_webhook_secret_configured',
    'receipt_lifecycle_verified', 'notes'
  ];
  unknown_fields text[];
begin
  if public.current_user_role() <> 'super_admin'::public.user_role then
    raise exception 'Only an active real super admin can update release provider settings.' using errcode = '42501';
  end if;
  if payload is null or jsonb_typeof(payload) <> 'object' then
    raise exception 'Provider settings payload must be a JSON object.' using errcode = '22023';
  end if;

  select coalesce(array_agg(key), '{}') into unknown_fields
  from jsonb_object_keys(payload) key
  where not (key = any(allowed_fields));
  if cardinality(unknown_fields) > 0 then
    raise exception 'Unsupported provider setting fields: %', array_to_string(unknown_fields, ', ') using errcode = '22023';
  end if;

  select * into current_row from public.release_provider_settings where environment = 'production' for update;
  if not found then raise exception 'Production provider settings row is missing.'; end if;
  next_row := current_row;

  next_row.google_status := coalesce(nullif(trim(payload->>'google_status'), ''), current_row.google_status);
  next_row.google_web_client_id := case when payload ? 'google_web_client_id' then nullif(trim(payload->>'google_web_client_id'), '') else current_row.google_web_client_id end;
  next_row.google_ios_client_id := case when payload ? 'google_ios_client_id' then nullif(trim(payload->>'google_ios_client_id'), '') else current_row.google_ios_client_id end;
  next_row.google_android_client_id := case when payload ? 'google_android_client_id' then nullif(trim(payload->>'google_android_client_id'), '') else current_row.google_android_client_id end;
  next_row.google_supabase_provider_configured := case when payload ? 'google_supabase_provider_configured' then (payload->>'google_supabase_provider_configured')::boolean else current_row.google_supabase_provider_configured end;
  next_row.apple_status := coalesce(nullif(trim(payload->>'apple_status'), ''), current_row.apple_status);
  next_row.apple_services_id := case when payload ? 'apple_services_id' then nullif(trim(payload->>'apple_services_id'), '') else current_row.apple_services_id end;
  next_row.apple_team_id := case when payload ? 'apple_team_id' then upper(nullif(trim(payload->>'apple_team_id'), '')) else current_row.apple_team_id end;
  next_row.apple_key_id := case when payload ? 'apple_key_id' then upper(nullif(trim(payload->>'apple_key_id'), '')) else current_row.apple_key_id end;
  next_row.apple_supabase_provider_configured := case when payload ? 'apple_supabase_provider_configured' then (payload->>'apple_supabase_provider_configured')::boolean else current_row.apple_supabase_provider_configured end;
  next_row.payment_status := coalesce(nullif(trim(payload->>'payment_status'), ''), current_row.payment_status);
  next_row.payment_provider := coalesce(nullif(lower(trim(payload->>'payment_provider')), ''), current_row.payment_provider);
  next_row.revenuecat_ios_public_api_key := case when payload ? 'revenuecat_ios_public_api_key' then nullif(trim(payload->>'revenuecat_ios_public_api_key'), '') else current_row.revenuecat_ios_public_api_key end;
  next_row.revenuecat_android_public_api_key := case when payload ? 'revenuecat_android_public_api_key' then nullif(trim(payload->>'revenuecat_android_public_api_key'), '') else current_row.revenuecat_android_public_api_key end;
  next_row.revenuecat_offering_id := coalesce(nullif(trim(payload->>'revenuecat_offering_id'), ''), current_row.revenuecat_offering_id);
  next_row.revenuecat_premium_product_id := case when payload ? 'revenuecat_premium_product_id' then nullif(trim(payload->>'revenuecat_premium_product_id'), '') else current_row.revenuecat_premium_product_id end;
  next_row.revenuecat_gold_product_id := case when payload ? 'revenuecat_gold_product_id' then nullif(trim(payload->>'revenuecat_gold_product_id'), '') else current_row.revenuecat_gold_product_id end;
  next_row.revenuecat_premium_entitlement_id := coalesce(nullif(trim(payload->>'revenuecat_premium_entitlement_id'), ''), current_row.revenuecat_premium_entitlement_id);
  next_row.revenuecat_gold_entitlement_id := coalesce(nullif(trim(payload->>'revenuecat_gold_entitlement_id'), ''), current_row.revenuecat_gold_entitlement_id);
  next_row.store_products_configured := case when payload ? 'store_products_configured' then (payload->>'store_products_configured')::boolean else current_row.store_products_configured end;
  next_row.payment_webhook_secret_configured := case when payload ? 'payment_webhook_secret_configured' then (payload->>'payment_webhook_secret_configured')::boolean else current_row.payment_webhook_secret_configured end;
  next_row.receipt_lifecycle_verified := case when payload ? 'receipt_lifecycle_verified' then (payload->>'receipt_lifecycle_verified')::boolean else current_row.receipt_lifecycle_verified end;
  next_row.notes := case when payload ? 'notes' then coalesce(trim(payload->>'notes'), '') else current_row.notes end;

  update public.release_provider_settings set
    google_status = next_row.google_status,
    google_web_client_id = next_row.google_web_client_id,
    google_ios_client_id = next_row.google_ios_client_id,
    google_android_client_id = next_row.google_android_client_id,
    google_supabase_provider_configured = next_row.google_supabase_provider_configured,
    apple_status = next_row.apple_status,
    apple_services_id = next_row.apple_services_id,
    apple_team_id = next_row.apple_team_id,
    apple_key_id = next_row.apple_key_id,
    apple_supabase_provider_configured = next_row.apple_supabase_provider_configured,
    payment_status = next_row.payment_status,
    payment_provider = next_row.payment_provider,
    revenuecat_ios_public_api_key = next_row.revenuecat_ios_public_api_key,
    revenuecat_android_public_api_key = next_row.revenuecat_android_public_api_key,
    revenuecat_offering_id = next_row.revenuecat_offering_id,
    revenuecat_premium_product_id = next_row.revenuecat_premium_product_id,
    revenuecat_gold_product_id = next_row.revenuecat_gold_product_id,
    revenuecat_premium_entitlement_id = next_row.revenuecat_premium_entitlement_id,
    revenuecat_gold_entitlement_id = next_row.revenuecat_gold_entitlement_id,
    store_products_configured = next_row.store_products_configured,
    payment_webhook_secret_configured = next_row.payment_webhook_secret_configured,
    receipt_lifecycle_verified = next_row.receipt_lifecycle_verified,
    notes = next_row.notes,
    updated_by = auth.uid()
  where environment = 'production'
  returning * into next_row;

  insert into public.admin_actions (admin_id, action, target_type, metadata)
  values (auth.uid(), 'release_provider_settings_updated', 'release_provider_settings',
    jsonb_build_object('environment', 'production', 'changed_fields', (select jsonb_agg(key order by key) from jsonb_object_keys(payload) key)));
  return next_row;
end;
$$;

revoke all on function public.admin_update_release_provider_settings(jsonb) from public, anon;
grant execute on function public.admin_update_release_provider_settings(jsonb) to authenticated, service_role;

comment on table public.release_provider_settings is 'Non-secret provider identifiers and audited readiness state. Private keys, webhook secrets, and service-role credentials are forbidden.';

-- B01: one owner-bound creation per client attempt. Existing clients and RLS stay unchanged.
-- Rollback: drop only this 13-argument overload; retain all created rows.
create or replace function public.create_service_profile_with_offerings(
  p_business_name text,
  p_bio text,
  p_category text,
  p_subcategories text[],
  p_location text,
  p_price_indication text,
  p_tags text[],
  p_profile_media_asset_id uuid,
  p_cover_media_asset_id uuid,
  p_offerings jsonb,
  p_gallery_media_asset_ids uuid[],
  p_listing_period text,
  p_client_action_id uuid
)
returns table (provider_id uuid, service_id uuid)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_owner_id uuid := auth.uid();
  v_provider_id uuid;
  v_service_id uuid;
  v_first_offering jsonb;
begin
  if v_owner_id is null then
    raise exception 'You must be signed in to create a service profile.' using errcode = '42501';
  end if;
  if p_client_action_id is null then
    raise exception 'A service publication attempt is required.' using errcode = '22023';
  end if;

  -- Serialize the same attempt, including a cross-owner collision. Table RLS still applies.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('service-profile:' || p_client_action_id::text, 0));
  select sp.id into v_provider_id
  from public.service_providers sp
  where sp.id = p_client_action_id and sp.owner_id = v_owner_id and sp.deleted_at is null;
  if v_provider_id is not null then
    select s.id into v_service_id from public.services s
    where s.provider_id = v_provider_id order by s.created_at, s.id limit 1;
    if v_service_id is null then
      raise exception 'The original service publication cannot be confirmed.' using errcode = '22023';
    end if;
    -- Confirmation is not an edit: later retries cannot replace the first committed content.
    return query select v_provider_id, v_service_id;
    return;
  end if;

  if length(trim(coalesce(p_business_name, ''))) < 2 then
    raise exception 'Provider name must contain at least 2 characters.';
  end if;
  if length(trim(coalesce(p_location, ''))) < 2 then
    raise exception 'Service location is required.';
  end if;
  if length(trim(coalesce(p_bio, ''))) < 2 then
    raise exception 'Service description is required.';
  end if;
  if length(trim(coalesce(p_category, ''))) < 1 or coalesce(cardinality(p_subcategories), 0) = 0 then
    raise exception 'A service category and at least one subcategory are required.';
  end if;
  if jsonb_typeof(coalesce(p_offerings, '[]'::jsonb)) <> 'array'
    or jsonb_array_length(coalesce(p_offerings, '[]'::jsonb)) = 0
  then
    raise exception 'At least one service offering is required.';
  end if;
  select item into v_first_offering
  from jsonb_array_elements(p_offerings) with ordinality as offered(item, position)
  where length(trim(coalesce(item->>'name', ''))) > 0
  order by position limit 1;
  if v_first_offering is null then
    raise exception 'At least one named service offering is required.';
  end if;

  insert into public.service_providers (
    id, owner_id, display_name, business_name, bio, category, subcategories,
    location_label, price_indication, tags, profile_media_asset_id,
    cover_media_asset_id, status, approved_at
  ) values (
    p_client_action_id, v_owner_id, trim(p_business_name), trim(p_business_name), trim(p_bio), trim(p_category), p_subcategories,
    trim(p_location), nullif(trim(coalesce(p_price_indication, '')), ''), coalesce(p_tags, '{}'),
    p_profile_media_asset_id, p_cover_media_asset_id, 'pending', null
  ) returning id into v_provider_id;

  insert into public.services (
    provider_id, title, description, price_label, duration_label,
    location_label, tags, status
  ) values (
    v_provider_id, trim(v_first_offering->>'name'), trim(p_bio),
    nullif(trim(coalesce(v_first_offering->>'price', p_price_indication, '')), ''),
    nullif(trim(coalesce(v_first_offering->>'duration', '')), ''),
    trim(p_location), coalesce(p_tags, '{}'), 'pending'
  ) returning id into v_service_id;

  insert into public.service_offerings (
    provider_id, service_id, name, price_label, duration_label, sort_order, status
  ) select
    v_provider_id, v_service_id, trim(item->>'name'),
    nullif(trim(coalesce(item->>'price', p_price_indication, '')), ''),
    nullif(trim(coalesce(item->>'duration', '')), ''), (position - 1)::integer, 'pending'
  from jsonb_array_elements(p_offerings) with ordinality as offered(item, position)
  where length(trim(coalesce(item->>'name', ''))) > 0;

  insert into public.service_gallery (service_id, media_asset_id, sort_order)
  select v_service_id, media_asset_id, (position - 1)::integer
  from unnest(coalesce(p_gallery_media_asset_ids, '{}')) with ordinality as gallery(media_asset_id, position);

  insert into public.service_listings (provider_id, listing_period, status)
  values (v_provider_id, trim(p_listing_period), 'pending_payment');

  return query select v_provider_id, v_service_id;
end;
$$;

revoke all on function public.create_service_profile_with_offerings(text, text, text, text[], text, text, text[], uuid, uuid, jsonb, uuid[], text, uuid) from public, anon;
grant execute on function public.create_service_profile_with_offerings(text, text, text, text[], text, text, text[], uuid, uuid, jsonb, uuid[], text, uuid) to authenticated, service_role;

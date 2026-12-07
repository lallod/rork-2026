-- First public beta feedback: managed homeland choices and atomic service creation.

insert into public.profile_option_groups (slug, label, sort_order, active)
values ('homeland_connection', 'Connection to homeland', 95, true)
on conflict (slug) do update set
  label = excluded.label,
  sort_order = excluded.sort_order,
  active = excluded.active;

insert into public.profile_options (group_slug, value, label, keywords, sort_order, active)
values
  ('homeland_connection', 'I live in Kurdistan', 'I live in Kurdistan', array['live','home'], 10, true),
  ('homeland_connection', 'I grew up in Kurdistan', 'I grew up in Kurdistan', array['grew up','childhood'], 20, true),
  ('homeland_connection', 'My close family lives there', 'My close family lives there', array['family'], 30, true),
  ('homeland_connection', 'I visit often', 'I visit often', array['visit','often'], 40, true),
  ('homeland_connection', 'I visit sometimes', 'I visit sometimes', array['visit','sometimes'], 50, true),
  ('homeland_connection', 'I want to reconnect', 'I want to reconnect', array['reconnect'], 60, true),
  ('homeland_connection', 'I have not visited yet', 'I have not visited yet', array['not visited'], 70, true),
  ('homeland_connection', 'Prefer not to say', 'Prefer not to say', array['private'], 80, true)
on conflict (group_slug, value) do update set
  label = excluded.label,
  keywords = excluded.keywords,
  sort_order = excluded.sort_order,
  active = excluded.active;

create or replace function public.guard_service_gallery_visible_service()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  service_owner_id uuid;
  service_status text;
begin
  select sp.owner_id, s.status::text
  into service_owner_id, service_status
  from public.services s
  join public.service_providers sp on sp.id = s.provider_id
  where s.id = new.service_id
    and s.deleted_at is null
    and sp.deleted_at is null;

  if service_owner_id is null
    or service_status in ('hidden', 'deleted', 'rejected')
    or (service_owner_id <> auth.uid() and not public.is_admin() and not public.is_public_service(new.service_id))
  then
    raise exception 'Service gallery requires a visible service or a writable service owned by the current user.';
  end if;

  if new.media_asset_id is not null and not exists (
    select 1
    from public.media_assets ma
    where ma.id = new.media_asset_id
      and ma.owner_id = service_owner_id
      and ma.deleted_at is null
  ) then
    raise exception 'Service gallery media must belong to the service provider owner.';
  end if;

  return new;
end;
$$;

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
  p_listing_period text
)
returns table (provider_id uuid, service_id uuid)
language plpgsql
set search_path = ''
as $$
declare
  v_owner_id uuid := auth.uid();
  v_provider_id uuid;
  v_service_id uuid;
  v_first_offering jsonb;
begin
  if v_owner_id is null then
    raise exception 'You must be signed in to create a service profile.';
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

  select item
  into v_first_offering
  from jsonb_array_elements(p_offerings) with ordinality as offered(item, position)
  where length(trim(coalesce(item->>'name', ''))) > 0
  order by position
  limit 1;

  if v_first_offering is null then
    raise exception 'At least one named service offering is required.';
  end if;

  insert into public.service_providers (
    owner_id, display_name, business_name, bio, category, subcategories,
    location_label, price_indication, tags, profile_media_asset_id,
    cover_media_asset_id, status, approved_at
  ) values (
    v_owner_id, trim(p_business_name), trim(p_business_name), trim(p_bio), trim(p_category), p_subcategories,
    trim(p_location), nullif(trim(coalesce(p_price_indication, '')), ''), coalesce(p_tags, '{}'),
    p_profile_media_asset_id, p_cover_media_asset_id, 'pending', null
  )
  returning id into v_provider_id;

  insert into public.services (
    provider_id, title, description, price_label, duration_label,
    location_label, tags, status
  ) values (
    v_provider_id,
    trim(v_first_offering->>'name'),
    trim(p_bio),
    nullif(trim(coalesce(v_first_offering->>'price', p_price_indication, '')), ''),
    nullif(trim(coalesce(v_first_offering->>'duration', '')), ''),
    trim(p_location),
    coalesce(p_tags, '{}'),
    'pending'
  )
  returning id into v_service_id;

  insert into public.service_offerings (
    provider_id, service_id, name, price_label, duration_label, sort_order, status
  )
  select
    v_provider_id,
    v_service_id,
    trim(item->>'name'),
    nullif(trim(coalesce(item->>'price', p_price_indication, '')), ''),
    nullif(trim(coalesce(item->>'duration', '')), ''),
    (position - 1)::integer,
    'pending'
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

revoke all on function public.create_service_profile_with_offerings(text, text, text, text[], text, text, text[], uuid, uuid, jsonb, uuid[], text) from public;
grant execute on function public.create_service_profile_with_offerings(text, text, text, text[], text, text, text[], uuid, uuid, jsonb, uuid[], text) to authenticated, service_role;

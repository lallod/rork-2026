-- A stale form is an HTTP conflict, not a retryable serialization failure.
-- Preserve function signatures, access checks, locks, grants and all row data.

create or replace function public.update_pending_service_provider_basics(
  p_provider_id uuid,
  p_expected_updated_at timestamptz,
  p_business_name text,
  p_bio text,
  p_location text,
  p_price_indication text
)
returns table (provider_id uuid, updated_at timestamptz)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  provider public.service_providers%rowtype;
  business_name_value text := trim(coalesce(p_business_name, ''));
  bio_value text := trim(coalesce(p_bio, ''));
  location_value text := trim(coalesce(p_location, ''));
  price_value text := trim(coalesce(p_price_indication, ''));
begin
  if actor is null or not public.is_real_active_profile(actor) then
    raise exception 'Service editing is unavailable.' using errcode = '42501';
  end if;
  if p_provider_id is null or p_expected_updated_at is null
    or length(business_name_value) not between 2 and 160
    or length(bio_value) not between 2 and 4000
    or length(location_value) not between 2 and 160
    or length(price_value) > 160 then
    raise exception 'Check the service details.' using errcode = '22023';
  end if;

  select sp.* into provider from public.service_providers sp
  where sp.id = p_provider_id and sp.owner_id = actor and sp.deleted_at is null
  for update;
  if not found or provider.status::text <> 'pending' then
    raise exception 'Service editing is unavailable.' using errcode = '42501';
  end if;

  -- Reconcile a lost successful reply without a second mutation or a new profile.
  if provider.business_name is not distinct from business_name_value
    and provider.display_name is not distinct from business_name_value
    and provider.bio is not distinct from bio_value
    and provider.location_label is not distinct from location_value
    and coalesce(provider.price_indication, '') = price_value then
    return query select provider.id, provider.updated_at;
    return;
  end if;
  if provider.updated_at is distinct from p_expected_updated_at then
    raise exception 'This service changed. Your edits were not saved.' using errcode = 'PT409';
  end if;

  return query
    update public.service_providers sp set
      business_name = business_name_value,
      display_name = business_name_value,
      bio = bio_value,
      location_label = location_value,
      price_indication = nullif(price_value, ''),
      updated_at = pg_catalog.now()
    where sp.id = provider.id and sp.owner_id = actor and sp.deleted_at is null and sp.status = 'pending'
    returning sp.id, sp.updated_at;
end;
$$;

create or replace function public.update_pending_service_catalogue(p_provider_id uuid, p_expected jsonb, p_value jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_current jsonb;
  v_value jsonb;
  v_offerings jsonb := '[]'::jsonb;
  v_item jsonb;
  v_id uuid;
  v_ids uuid[] := '{}';
  v_category text;
  v_label text;
  v_subcategories text[];
  v_allowed text[];
  v_service_id uuid;
  v_tags text[];
  v_old_tags text[];
  v_position integer := 0;
  v_now timestamptz := clock_timestamp();
begin
  if p_provider_id is null or jsonb_typeof(p_expected) is distinct from 'object' or jsonb_typeof(p_value) is distinct from 'object'
    or (select array_agg(key order by key) from jsonb_object_keys(p_value) key) is distinct from array['category','offerings','subcategories']::text[]
    or jsonb_typeof(p_value->'category') is distinct from 'string' or jsonb_typeof(p_value->'subcategories') is distinct from 'array'
    or jsonb_typeof(p_value->'offerings') is distinct from 'array' then
    raise exception using errcode = '22023', message = 'Check the service details.';
  end if;
  if jsonb_array_length(p_value->'offerings') not between 1 and 20 or jsonb_array_length(p_value->'subcategories') not between 1 and 30
    or exists(select 1 from jsonb_array_elements(p_value->'subcategories') item where jsonb_typeof(item) <> 'string') then
    raise exception using errcode = '22023', message = 'Check the service details.';
  end if;
  v_category := btrim(p_value->>'category');
  select array_agg(btrim(value) order by ordinal) into v_subcategories
    from jsonb_array_elements_text(p_value->'subcategories') with ordinality item(value,ordinal);
  if length(v_category) not between 1 and 160 or v_category = 'all' or exists(select 1 from unnest(v_subcategories) item where length(item) not between 1 and 160)
    or cardinality(v_subcategories) <> (select count(distinct item) from unnest(v_subcategories) item) then
    raise exception using errcode = '22023', message = 'Check the service details.';
  end if;
  for v_item in select value from jsonb_array_elements(p_value->'offerings') loop
    if jsonb_typeof(v_item) is distinct from 'object' or
      (select array_agg(key order by key) from jsonb_object_keys(v_item) key) is distinct from array['duration','id','name','price']::text[]
      or jsonb_typeof(v_item->'id') is distinct from 'string' or jsonb_typeof(v_item->'name') is distinct from 'string'
      or jsonb_typeof(v_item->'price') is distinct from 'string' or jsonb_typeof(v_item->'duration') is distinct from 'string'
      or (v_item->>'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      or length(btrim(v_item->>'name')) not between 1 and 120 or length(btrim(v_item->>'price')) > 80 or length(btrim(v_item->>'duration')) > 40 then
      raise exception using errcode = '22023', message = 'Check the service details.';
    end if;
    v_id := (v_item->>'id')::uuid;
    if v_id = any(v_ids) then raise exception using errcode = '22023', message = 'Check the service details.'; end if;
    v_ids := array_append(v_ids, v_id);
    v_offerings := v_offerings || jsonb_build_array(jsonb_build_object('id', v_id, 'name', btrim(v_item->>'name'), 'price', btrim(v_item->>'price'), 'duration', btrim(v_item->>'duration')));
  end loop;
  v_value := jsonb_build_object('category', v_category, 'subcategories', v_subcategories, 'offerings', v_offerings);
  -- Lock existing rows before comparing the complete snapshot. No partial child updates.
  perform 1 from public.service_providers where id = p_provider_id and owner_id = auth.uid() for update;
  perform 1 from public.services where provider_id = p_provider_id order by id for update;
  perform 1 from public.service_offerings where provider_id = p_provider_id order by id for update;
  v_current := public.get_pending_service_catalogue(p_provider_id);
  v_service_id := (v_current->>'serviceId')::uuid;
  if v_value = v_current - 'id' - 'ownerId' - 'serviceId' - 'revision' then return v_current; end if;
  if v_current <> p_expected then
    raise exception using errcode = 'PT409', message = 'This service changed. Your edits were not saved.';
  end if;
  if v_category <> v_current->>'category' or to_jsonb(v_subcategories) <> v_current->'subcategories' then
    if exists(select 1 from public.service_category_options where active and parent_slug is null) then
      select label into v_label from public.service_category_options where slug = v_category and active and parent_slug is null;
      select array_agg(label) into v_allowed from public.service_category_options where parent_slug = v_category and active;
    else
      select name, subcategories into v_label, v_allowed from public.service_categories where coalesce(nullif(slug,''),id::text) = v_category;
    end if;
    if v_label is null then raise exception using errcode = '22023', message = 'Check the service details.'; end if;
    if coalesce(cardinality(v_allowed),0) = 0 then v_allowed := array[v_label]; end if;
    if not (v_subcategories <@ v_allowed) then raise exception using errcode = '22023', message = 'Check the service details.'; end if;
  end if;
  select array_agg('#' || regexp_replace(lower(item), '[^a-z0-9]+', '', 'g')) into v_old_tags
    from jsonb_array_elements_text(v_current->'subcategories') item;
  select coalesce(array_agg(distinct tag order by tag), '{}'::text[]) into v_tags from (
    select tag from public.service_providers provider, unnest(provider.tags) tag
      where provider.id = p_provider_id and not (tag = any(coalesce(v_old_tags, '{}'::text[])))
    union select '#' || regexp_replace(lower(item), '[^a-z0-9]+', '', 'g') from unnest(v_subcategories) item
  ) tags where tag <> '#';
  for v_item in select value from jsonb_array_elements(v_offerings) loop
    v_id := (v_item->>'id')::uuid;
    if exists(select 1 from public.service_offerings where id = v_id and provider_id = p_provider_id and service_id = v_service_id and deleted_at is null) then
      update public.service_offerings set name = v_item->>'name', price_label = nullif(v_item->>'price',''), duration_label = nullif(v_item->>'duration',''),
        sort_order = v_position, updated_at = v_now where id = v_id;
    else
      insert into public.service_offerings(id,provider_id,service_id,name,price_label,duration_label,sort_order,status)
        values(v_id,p_provider_id,v_service_id,v_item->>'name',nullif(v_item->>'price',''),nullif(v_item->>'duration',''),v_position,'pending');
    end if;
    v_position := v_position + 1;
  end loop;
  update public.service_offerings set deleted_at = v_now, updated_at = v_now
    where provider_id = p_provider_id and deleted_at is null and not (id = any(v_ids));
  update public.services set title = v_offerings->0->>'name', price_label = nullif(v_offerings->0->>'price',''),
    duration_label = nullif(v_offerings->0->>'duration',''), tags = v_tags, updated_at = v_now where id = v_service_id;
  update public.service_providers set category = v_category, subcategories = v_subcategories, tags = v_tags, updated_at = v_now where id = p_provider_id;
  return public.get_pending_service_catalogue(p_provider_id);
end;
$$;

create or replace function public.update_pending_service_media(p_provider_id uuid,p_expected jsonb,p_value jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_current jsonb;
  v_value jsonb;
  v_logo uuid;
  v_cover uuid;
  v_gallery uuid[] := '{}';
  v_assets uuid[];
  v_item jsonb;
  v_asset uuid;
  v_service_id uuid;
  v_position integer := 0;
  v_now timestamptz := clock_timestamp();
begin
  if p_provider_id is null or jsonb_typeof(p_expected) is distinct from 'object' or jsonb_typeof(p_value) is distinct from 'object'
    or (select array_agg(key order by key) from jsonb_object_keys(p_value) key) is distinct from array['coverId','galleryIds','logoId']::text[]
    or jsonb_typeof(p_value->'galleryIds') is distinct from 'array' then
    raise exception using errcode = '22023', message = 'Check the service details.';
  end if;
  if jsonb_array_length(p_value->'galleryIds') > 8 then
    raise exception using errcode = '22023', message = 'Check the service details.';
  end if;
  for v_item in select value from jsonb_array_elements(jsonb_build_array(p_value->'logoId',p_value->'coverId') || (p_value->'galleryIds')) loop
    if v_item <> 'null'::jsonb and (jsonb_typeof(v_item) is distinct from 'string'
      or (v_item #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$') then
      raise exception using errcode = '22023', message = 'Check the service details.';
    end if;
  end loop;
  if exists(select 1 from jsonb_array_elements(p_value->'galleryIds') item where item = 'null'::jsonb) then
    raise exception using errcode = '22023', message = 'Check the service details.';
  end if;
  v_logo := (p_value->>'logoId')::uuid;
  v_cover := (p_value->>'coverId')::uuid;
  select coalesce(array_agg(value::uuid order by ordinal),'{}'::uuid[]) into v_gallery
    from jsonb_array_elements_text(p_value->'galleryIds') with ordinality item(value,ordinal);
  if cardinality(v_gallery) <> (select count(distinct item) from unnest(v_gallery) item) then
    raise exception using errcode = '22023', message = 'Check the service details.';
  end if;
  v_value := jsonb_build_object('logoId',v_logo,'coverId',v_cover,'galleryIds',v_gallery);
  perform 1 from public.service_providers where id = p_provider_id and owner_id = auth.uid() for update;
  perform 1 from public.services where provider_id = p_provider_id order by id for update;
  perform 1 from public.service_gallery where service_id in (select id from public.services where provider_id = p_provider_id) order by id for update;
  v_current := public.get_pending_service_media(p_provider_id);
  if v_value = v_current - 'id' - 'ownerId' - 'serviceId' - 'name' - 'revision' then return v_current; end if;
  if v_current <> p_expected then
    raise exception using errcode = 'PT409', message = 'This service changed. Your edits were not saved.';
  end if;
  v_service_id := (v_current->>'serviceId')::uuid;
  v_assets := array_remove(array[v_logo,v_cover] || v_gallery,null);
  -- Locks also serialize against media cleanup. Existing reference triggers remain authoritative.
  perform 1 from public.media_assets where id = any(v_assets) order by id for share;
  if exists(select 1 from unnest(v_assets) asset_id where not exists(
    select 1 from public.media_assets media where media.id = asset_id and media.owner_id = auth.uid()
      and media.bucket = 'service-media' and media.deleted_at is null and media.status in ('pending','approved')
      and media.external_url is null and split_part(media.storage_path,'/',1) = auth.uid()::text
      and media.storage_path !~ '(^|/)\.\.(/|$)' and position(chr(92) in media.storage_path) = 0
  )) then
    raise exception using errcode = '42501', message = 'Service editing is unavailable.';
  end if;
  -- Removing a gallery reference never removes a stored media object.
  delete from public.service_gallery where service_id = v_service_id
    and (media_asset_id is null or not (media_asset_id = any(v_gallery)));
  foreach v_asset in array v_gallery loop
    update public.service_gallery set sort_order = v_position where service_id = v_service_id and media_asset_id = v_asset;
    if not found then
      insert into public.service_gallery(service_id,media_asset_id,sort_order) values(v_service_id,v_asset,v_position);
    end if;
    v_position := v_position + 1;
  end loop;
  update public.service_providers set profile_media_asset_id = v_logo,cover_media_asset_id = v_cover,updated_at = v_now where id = p_provider_id;
  update public.services set updated_at = v_now where id = v_service_id;
  return public.get_pending_service_media(p_provider_id);
end;
$$;

create or replace function public.prepare_service_revision(p_provider_id uuid, p_expected_revision text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_current jsonb;
  v_now timestamptz := clock_timestamp();
begin
  if auth.uid() is null or not public.is_real_active_profile(auth.uid()) then
    raise exception using errcode = '42501', message = 'Service editing is unavailable.';
  end if;
  if p_provider_id is null or p_expected_revision is null or p_expected_revision !~ '^[a-f0-9]{32}$' then
    raise exception using errcode = '22023', message = 'Check the service details.';
  end if;
  perform 1 from public.service_providers where id = p_provider_id and owner_id = auth.uid() and deleted_at is null for update;
  if not found then raise exception using errcode = '42501', message = 'Service editing is unavailable.'; end if;
  perform 1 from public.services where provider_id = p_provider_id order by id for update;
  perform 1 from public.service_offerings where provider_id = p_provider_id order by id for update;
  perform 1 from public.service_gallery where service_id in (select id from public.services where provider_id = p_provider_id) order by id for update;
  v_current := public.get_service_revision_state(p_provider_id);
  -- A retry may continue the current draft, but never repeats a moderation change.
  if v_current->>'status' = 'pending' then return v_current; end if;
  if v_current->>'revision' <> p_expected_revision then
    raise exception using errcode = 'PT409', message = 'This service changed. Your edits were not saved.';
  end if;
  update public.service_providers set status = 'pending', approved_at = null, updated_at = v_now where id = p_provider_id;
  update public.services set status = 'pending', updated_at = v_now where provider_id = p_provider_id and deleted_at is null;
  update public.service_offerings set status = 'pending', updated_at = v_now where provider_id = p_provider_id and deleted_at is null;
  return public.get_service_revision_state(p_provider_id);
end;
$$;


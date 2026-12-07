-- Edit only an owner's pending catalogue; listings, media and approval stay untouched.
create or replace function public.get_pending_service_catalogue(p_provider_id uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_provider public.service_providers%rowtype;
  v_service public.services%rowtype;
  v_offerings jsonb;
  v_versions jsonb;
begin
  if auth.uid() is null or not public.is_real_active_profile(auth.uid()) then
    raise exception using errcode = '42501', message = 'Service editing is unavailable.';
  end if;
  select * into v_provider from public.service_providers
    where id = p_provider_id and owner_id = auth.uid() and status = 'pending' and deleted_at is null;
  if not found then raise exception using errcode = '42501', message = 'Service editing is unavailable.'; end if;
  if (select count(*) from public.services where provider_id = p_provider_id and deleted_at is null) <> 1 then
    raise exception using errcode = '22023', message = 'Service editing is unavailable.';
  end if;
  select * into v_service from public.services where provider_id = p_provider_id and deleted_at is null and status = 'pending';
  if not found or exists (select 1 from public.service_offerings where provider_id = p_provider_id and deleted_at is null
    and (status <> 'pending' or service_id is distinct from v_service.id)) then
    raise exception using errcode = '42501', message = 'Service editing is unavailable.';
  end if;
  select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'price', coalesce(price_label, ''), 'duration', coalesce(duration_label, '')) order by sort_order, id),
    jsonb_object_agg(id::text, updated_at)
    into v_offerings, v_versions from public.service_offerings where provider_id = p_provider_id and deleted_at is null;
  if v_offerings is null or jsonb_array_length(v_offerings) not between 1 and 20 then
    raise exception using errcode = '22023', message = 'Service editing is unavailable.';
  end if;
  return jsonb_build_object('id', v_provider.id, 'ownerId', v_provider.owner_id, 'serviceId', v_service.id,
    'category', v_provider.category, 'subcategories', v_provider.subcategories, 'offerings', v_offerings,
    'revision', jsonb_build_object('provider', v_provider.updated_at, 'service', v_service.updated_at, 'offerings', v_versions));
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
    raise exception using errcode = '40001', message = 'This service changed. Your edits were not saved.';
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

revoke all on function public.get_pending_service_catalogue(uuid) from public, anon, service_role;
revoke all on function public.update_pending_service_catalogue(uuid,jsonb,jsonb) from public, anon, service_role;
grant execute on function public.get_pending_service_catalogue(uuid) to authenticated;
grant execute on function public.update_pending_service_catalogue(uuid,jsonb,jsonb) to authenticated;

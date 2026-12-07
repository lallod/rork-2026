-- Replace only references on an owner's pending service; stored assets are retained.
create or replace function public.get_pending_service_media(p_provider_id uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_provider public.service_providers%rowtype;
  v_service public.services%rowtype;
  v_gallery jsonb;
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
  if not found then raise exception using errcode = '42501', message = 'Service editing is unavailable.'; end if;
  select coalesce(jsonb_agg(media_asset_id order by sort_order,id) filter(where media_asset_id is not null),'[]'::jsonb),
    coalesce(jsonb_agg(jsonb_build_object('id',id,'assetId',media_asset_id,'sortOrder',sort_order,'createdAt',created_at) order by sort_order,id),'[]'::jsonb)
    into v_gallery,v_versions from public.service_gallery where service_id = v_service.id;
  if jsonb_array_length(v_versions) > 8 or jsonb_array_length(v_gallery) <>
    (select count(distinct item) from jsonb_array_elements(v_gallery) item) then
    raise exception using errcode = '22023', message = 'Service editing is unavailable.';
  end if;
  return jsonb_build_object('id',v_provider.id,'ownerId',v_provider.owner_id,'serviceId',v_service.id,'name',coalesce(nullif(v_provider.business_name,''),v_provider.display_name),
    'logoId',v_provider.profile_media_asset_id,'coverId',v_provider.cover_media_asset_id,'galleryIds',v_gallery,
    'revision',jsonb_build_object('provider',v_provider.updated_at,'service',v_service.updated_at,'gallery',v_versions));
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
    raise exception using errcode = '40001', message = 'This service changed. Your edits were not saved.';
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

revoke all on function public.get_pending_service_media(uuid) from public,anon,service_role;
revoke all on function public.update_pending_service_media(uuid,jsonb,jsonb) from public,anon,service_role;
grant execute on function public.get_pending_service_media(uuid) to authenticated;
grant execute on function public.update_pending_service_media(uuid,jsonb,jsonb) to authenticated;

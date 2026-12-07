-- Resolve shared cards from current public content, never message-supplied preview URLs.
create or replace function public.resolve_beta_message_share(kind text, entity_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  viewer uuid := auth.uid();
  share_owner_id uuid;
  title text;
  image text;
  asset_id uuid;
  photo_path text;
  route_id text := entity_id::text;
  synthetic boolean := false;
  item record;
begin
  if viewer is null or entity_id is null or kind is null or kind not in ('post','event','service','profile') then return null; end if;
  if kind = 'profile' then
    select p.user_id, p.display_name into share_owner_id, title from public.profiles p
      where p.user_id=entity_id and public.can_view_public_profile(p.user_id,viewer)
        and public.is_real_active_profile(p.user_id);
    if found then
      select a.external_url, a.storage_path into image, photo_path from public.profile_photos pp
        join public.media_assets a on a.id=pp.media_asset_id and a.owner_id=pp.user_id
        where pp.user_id=share_owner_id and pp.status='approved' and pp.deleted_at is null
          and a.bucket='profile-photos' and a.status='approved' and a.deleted_at is null
          and not exists(select 1 from public.profile_photo_privacy_settings settings
            where settings.user_id=pp.user_id and settings.visibility_mode<>'visible')
        order by pp.is_primary desc, pp.sort_order, pp.id limit 1;
    elsif public.is_visible_beta_synthetic_profile(entity_id) then
      select p.id, p.display_name into share_owner_id, title from public.beta_synthetic_profiles p where p.id=entity_id;
      select photo.external_url into image from public.synthetic_photo_pool photo
        join public.beta_synthetic_profiles p on p.photo_identity_key=photo.identity_key
        where p.id=entity_id and photo.image_slot=0 and photo.status='available' and photo.deleted_at is null limit 1;
      synthetic := true;
    end if;
  elsif kind='event' then
    select e.organizer_id,e.title,e.cover_media_asset_id,e.cover_image_url into share_owner_id,title,asset_id,image
      from public.events e where e.id=entity_id and e.status='approved' and e.deleted_at is null
        and e.visibility='public' and public.is_real_active_profile(e.organizer_id);
  elsif kind='post' then
    select p.author_id,left(p.body,300) into share_owner_id,title from public.posts p
      where p.id=entity_id and p.status='approved' and p.deleted_at is null
        and p.visibility='public' and public.is_real_active_profile(p.author_id);
    if found then
      select pm.media_asset_id,pm.media_url into asset_id,image from public.post_media pm
        where pm.post_id=entity_id and pm.deleted_at is null order by pm.sort_order,pm.id limit 1;
    end if;
  elsif kind='service' then
    select p.owner_id,coalesce(nullif(p.business_name,''),p.display_name),coalesce(p.profile_media_asset_id,p.cover_media_asset_id)
      into share_owner_id,title,asset_id from public.service_providers p
      where p.id=entity_id and public.is_public_service_provider(p.id);
  end if;

  if share_owner_id is null and kind<>'profile' and public.is_visible_beta_synthetic_activity(entity_id,array[kind]) then
    select a.actor_profile_id,a.payload into item from public.beta_synthetic_activities a where a.id=entity_id;
    share_owner_id := item.actor_profile_id;
    title := case kind when 'event' then item.payload->>'title' when 'service' then item.payload->>'businessName' else item.payload->>'content' end;
    image := case kind when 'event' then item.payload->>'cover' when 'service' then item.payload->>'profileImage' else item.payload->>'mediaUrl' end;
    route_id := 'ai:' || entity_id::text;
    synthetic := true;
  end if;
  if share_owner_id is null then return null; end if;
  if synthetic then
    if exists(select 1 from public.beta_synthetic_profile_interactions i
      where i.user_id=viewer and i.profile_id=share_owner_id and i.interaction_type='block') then return null; end if;
    title := 'AI test: ' || coalesce(nullif(title,''),kind);
  elsif public.has_block_between(viewer,share_owner_id) then return null;
  end if;
  if asset_id is not null then
    -- An attached asset takes precedence; do not fall back to a legacy URL if it is unavailable.
    image := null;
    if not exists(select 1 from public.media_assets a where a.id=asset_id and a.owner_id=share_owner_id
      and a.status='approved' and a.deleted_at is null and a.bucket in ('post-media','event-media','service-media')) then
      asset_id := null;
    end if;
  end if;
  return jsonb_build_object('type',kind,'id',entity_id::text,'routeId',route_id,'title',left(coalesce(title,''),300),
    'image',image,'mediaAssetId',asset_id,'profilePath',photo_path,'isSynthetic',synthetic);
end;
$$;
revoke all on function public.resolve_beta_message_share(text,uuid) from public,anon,authenticated;

create or replace function public.beta_message_shared_entities(entities jsonb)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare entry jsonb; resolved jsonb; result jsonb := '[]'::jsonb;
begin
  if auth.uid() is null then raise exception 'Authentication required.' using errcode='42501'; end if;
  perform public.require_real_active_profile(auth.uid(),'Message sender');
  if entities is null or jsonb_typeof(entities)<>'array' then
    raise exception 'Invalid shared content.' using errcode='22023';
  end if;
  if jsonb_array_length(entities)>200 then raise exception 'Invalid shared content.' using errcode='22023'; end if;
  for entry in select distinct value from jsonb_array_elements(entities) loop
    if jsonb_typeof(entry)<>'object' or (entry->>'type') is null or (entry->>'type') not in ('post','event','service','profile')
      or (entry->>'id') is null or (entry->>'id') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
      raise exception 'Invalid shared content.' using errcode='22023';
    end if;
    resolved := public.resolve_beta_message_share(entry->>'type',(entry->>'id')::uuid);
    if resolved is not null then result := result || jsonb_build_array(resolved); end if;
  end loop;
  return result;
end;
$$;
revoke all on function public.beta_message_shared_entities(jsonb) from public,anon,authenticated;
grant execute on function public.beta_message_shared_entities(jsonb) to authenticated;

create or replace function public.send_beta_synthetic_profile_message(
  profile_id_value uuid, body_value text, message_type_value text default 'text',
  media_asset_id_value uuid default null, media_uri_value text default null,
  source_activity_id_value uuid default null, shared_entity_type_value text default null,
  shared_entity_id_value uuid default null, shared_entity_title_value text default null,
  shared_entity_image_value text default null, shared_entity_meta_value text default null,
  client_message_id_value uuid default null
)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  current_user_id uuid := auth.uid();
  attempt_id uuid := coalesce(client_message_id_value,gen_random_uuid());
  clean_body text := trim(coalesce(body_value,''));
  clean_message_type text := lower(trim(coalesce(message_type_value,'text')));
  clean_media_uri text := nullif(trim(coalesce(media_uri_value,'')),'');
  clean_shared_type text := nullif(trim(coalesce(shared_entity_type_value,'')),'');
  clean_shared_title text := nullif(trim(coalesce(shared_entity_title_value,'')),'');
  clean_shared_image text := nullif(trim(coalesce(shared_entity_image_value,'')),'');
  clean_shared_meta text := nullif(trim(coalesce(shared_entity_meta_value,'')),'');
  saved_message public.beta_synthetic_profile_messages;
begin
  if current_user_id is null then raise exception 'Authentication required.' using errcode='42501'; end if;
  perform public.require_real_active_profile(current_user_id,'Message sender');
  if not public.is_visible_beta_synthetic_profile(profile_id_value) then
    raise exception 'AI test profile is not available.' using errcode='22023';
  end if;
  if exists(select 1 from public.beta_synthetic_profile_interactions i where i.user_id=current_user_id
    and i.profile_id=profile_id_value and i.interaction_type='block') then
    raise exception 'Unblock this user before sending a message' using errcode='42501';
  end if;
  if clean_message_type not in ('text','image','voice','gif') then raise exception 'Unsupported message type.' using errcode='22023'; end if;
  if char_length(clean_body)>4000 then raise exception 'Message is too long.' using errcode='22023'; end if;
  if clean_body='' and media_asset_id_value is null and clean_media_uri is null then raise exception 'Message cannot be empty.' using errcode='22023'; end if;
  if source_activity_id_value is not null and not exists(select 1 from public.beta_synthetic_activities a
    where a.id=source_activity_id_value and a.actor_profile_id=profile_id_value and public.is_visible_beta_synthetic_activity(a.id,null)) then
    raise exception 'AI test source content is not available.' using errcode='22023';
  end if;
  if clean_media_uri is not null then raise exception 'Message media is not available.' using errcode='22023'; end if;
  if media_asset_id_value is not null and not exists(select 1 from public.media_assets a
    where a.id=media_asset_id_value and a.owner_id=current_user_id and a.bucket='message-media' and a.external_url is null
      and a.status in ('pending','approved') and split_part(a.storage_path,'/',1)=current_user_id::text
      and a.storage_path ~ '^[^/]+/.+' and a.storage_path !~ '(^|/)\.{1,2}(/|$)|[\\%?#]'
      and a.storage_path not like '%//%' and a.deleted_at is null) then
    raise exception 'Message media is not available.' using errcode='22023';
  end if;
  if clean_shared_image is not null or char_length(clean_shared_title)>300 or char_length(clean_shared_meta)>500 then
    raise exception 'Shared content is not available.' using errcode='22023';
  end if;
  if clean_shared_type is null and shared_entity_id_value is null then
    if clean_shared_title is not null then raise exception 'Shared content is not available.' using errcode='22023'; end if;
  elsif public.resolve_beta_message_share(clean_shared_type,shared_entity_id_value) is null then
    raise exception 'Shared content is not available.' using errcode='22023';
  end if;

  insert into public.beta_synthetic_profile_messages(profile_id,sender_id,body,message_type,media_asset_id,media_uri,
    source_activity_id,shared_entity_type,shared_entity_id,shared_entity_title,shared_entity_image,shared_entity_meta,client_message_id)
  values(profile_id_value,current_user_id,clean_body,clean_message_type,media_asset_id_value,clean_media_uri,
    source_activity_id_value,clean_shared_type,shared_entity_id_value,clean_shared_title,clean_shared_image,clean_shared_meta,attempt_id)
  on conflict(sender_id,client_message_id) do nothing returning * into saved_message;
  if saved_message.id is null then
    select item.* into saved_message from public.beta_synthetic_profile_messages item
      where item.sender_id=current_user_id and item.client_message_id=attempt_id for update;
    if not found then raise exception 'Could not save message' using errcode='40001'; end if;
  end if;
  if saved_message.deleted_at is not null then raise exception 'This message is no longer available. Your draft was kept.' using errcode='22023'; end if;
  if row(saved_message.profile_id,saved_message.sender_id,saved_message.body,saved_message.message_type,saved_message.media_asset_id,
    saved_message.media_uri,saved_message.source_activity_id,saved_message.shared_entity_type,saved_message.shared_entity_id,
    saved_message.shared_entity_title,saved_message.shared_entity_image,saved_message.shared_entity_meta)
    is distinct from row(profile_id_value,current_user_id,clean_body,clean_message_type,media_asset_id_value,clean_media_uri,
      source_activity_id_value,clean_shared_type,shared_entity_id_value,clean_shared_title,clean_shared_image,clean_shared_meta) then
    raise exception 'This message attempt already belongs to different content' using errcode='22023';
  end if;
  return jsonb_build_object('id',saved_message.id::text,'clientMessageId',saved_message.client_message_id::text,
    'sourceActivityId',saved_message.source_activity_id::text,'conversationId','ai-chat:' || saved_message.profile_id::text,
    'senderId',saved_message.sender_id::text,'recipientId',saved_message.profile_id::text,'text',saved_message.body,
    'createdAt',saved_message.created_at,'read',true,'type',saved_message.message_type,'mediaUri',saved_message.media_uri,
    'mediaAssetId',saved_message.media_asset_id,'sharedEntityType',saved_message.shared_entity_type,'sharedEntityId',saved_message.shared_entity_id,
    'sharedEntityTitle',saved_message.shared_entity_title,'sharedEntityImage',saved_message.shared_entity_image,'sharedEntityMeta',saved_message.shared_entity_meta);
end;
$$;
notify pgrst,'reload schema';

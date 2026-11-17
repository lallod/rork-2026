-- Preserve the legacy signature while making retry identity/content checks shared
-- by old clients and the versioned send contract. No historical rows are rewritten.
create or replace function public.send_beta_synthetic_profile_message(
  profile_id_value uuid,
  body_value text,
  message_type_value text default 'text',
  media_asset_id_value uuid default null,
  media_uri_value text default null,
  source_activity_id_value uuid default null,
  shared_entity_type_value text default null,
  shared_entity_id_value uuid default null,
  shared_entity_title_value text default null,
  shared_entity_image_value text default null,
  shared_entity_meta_value text default null,
  client_message_id_value uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_user_id uuid := auth.uid();
  attempt_id uuid := coalesce(client_message_id_value, gen_random_uuid());
  clean_body text := trim(coalesce(body_value, ''));
  clean_message_type text := lower(trim(coalesce(message_type_value, 'text')));
  clean_media_uri text := nullif(trim(coalesce(media_uri_value, '')), '');
  clean_shared_type text := nullif(trim(coalesce(shared_entity_type_value, '')), '');
  clean_shared_title text := nullif(trim(coalesce(shared_entity_title_value, '')), '');
  clean_shared_image text := nullif(trim(coalesce(shared_entity_image_value, '')), '');
  clean_shared_meta text := nullif(trim(coalesce(shared_entity_meta_value, '')), '');
  saved_message public.beta_synthetic_profile_messages;
begin
  if current_user_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  perform public.require_real_active_profile(current_user_id, 'Message sender');
  if not public.is_visible_beta_synthetic_profile(profile_id_value) then
    raise exception 'AI test profile is not available.' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.beta_synthetic_profile_interactions interaction
    where interaction.user_id = current_user_id
      and interaction.profile_id = profile_id_value
      and interaction.interaction_type = 'block'
  ) then
    raise exception 'Unblock this user before sending a message' using errcode = '42501';
  end if;
  if clean_message_type not in ('text', 'image', 'voice', 'gif') then
    raise exception 'Unsupported message type.' using errcode = '22023';
  end if;
  if char_length(clean_body) > 4000 then
    raise exception 'Message is too long.' using errcode = '22023';
  end if;
  if clean_body = '' and media_asset_id_value is null and clean_media_uri is null then
    raise exception 'Message cannot be empty.' using errcode = '22023';
  end if;
  if source_activity_id_value is not null and not exists (
    select 1 from public.beta_synthetic_activities activity
    where activity.id = source_activity_id_value
      and activity.actor_profile_id = profile_id_value
      and public.is_visible_beta_synthetic_activity(activity.id, null)
  ) then
    raise exception 'AI test source content is not available.' using errcode = '22023';
  end if;
  if media_asset_id_value is not null and not exists (
    select 1 from public.media_assets asset
    where asset.id = media_asset_id_value
      and asset.owner_id = current_user_id
      and asset.deleted_at is null
  ) then
    raise exception 'Message media is not available.' using errcode = '22023';
  end if;

  insert into public.beta_synthetic_profile_messages (
    profile_id, sender_id, body, message_type, media_asset_id, media_uri,
    source_activity_id, shared_entity_type, shared_entity_id, shared_entity_title,
    shared_entity_image, shared_entity_meta, client_message_id
  ) values (
    profile_id_value, current_user_id, clean_body, clean_message_type, media_asset_id_value, clean_media_uri,
    source_activity_id_value, clean_shared_type, shared_entity_id_value, clean_shared_title,
    clean_shared_image, clean_shared_meta, attempt_id
  )
  on conflict (sender_id, client_message_id) do nothing
  returning * into saved_message;

  if saved_message.id is null then
    -- A separate statement sees a concurrent winner at READ COMMITTED. Lock it
    -- through receipt construction without performing a no-op update/trigger.
    select item.* into saved_message
    from public.beta_synthetic_profile_messages item
    where item.sender_id = current_user_id and item.client_message_id = attempt_id
    for update;
    if not found then
      raise exception 'Could not save message' using errcode = '40001';
    end if;
  end if;
  if saved_message.deleted_at is not null then
    raise exception 'This message is no longer available. Your draft was kept.' using errcode = '22023';
  end if;
  if row(saved_message.profile_id, saved_message.sender_id, saved_message.body, saved_message.message_type,
    saved_message.media_asset_id, saved_message.media_uri, saved_message.source_activity_id,
    saved_message.shared_entity_type, saved_message.shared_entity_id, saved_message.shared_entity_title,
    saved_message.shared_entity_image, saved_message.shared_entity_meta)
    is distinct from row(profile_id_value, current_user_id, clean_body, clean_message_type,
    media_asset_id_value, clean_media_uri, source_activity_id_value,
    clean_shared_type, shared_entity_id_value, clean_shared_title, clean_shared_image, clean_shared_meta) then
    raise exception 'This message attempt already belongs to different content' using errcode = '22023';
  end if;

  return jsonb_build_object(
    'id', saved_message.id::text,
    'clientMessageId', saved_message.client_message_id::text,
    'sourceActivityId', saved_message.source_activity_id::text,
    'conversationId', 'ai-chat:' || saved_message.profile_id::text,
    'senderId', saved_message.sender_id::text,
    'recipientId', saved_message.profile_id::text,
    'text', saved_message.body,
    'createdAt', saved_message.created_at,
    'read', true,
    'type', saved_message.message_type,
    'mediaUri', saved_message.media_uri,
    'mediaAssetId', saved_message.media_asset_id,
    'sharedEntityType', saved_message.shared_entity_type,
    'sharedEntityId', saved_message.shared_entity_id,
    'sharedEntityTitle', saved_message.shared_entity_title,
    'sharedEntityImage', saved_message.shared_entity_image,
    'sharedEntityMeta', saved_message.shared_entity_meta
  );
end;
$$;

-- A distinct RPC lets the app fail before any legacy write when the migration
-- has not reached this environment yet. The app must not retry via the old RPC.
create or replace function public.send_beta_synthetic_profile_message_v2(
  profile_id_value uuid,
  body_value text,
  message_type_value text default 'text',
  media_asset_id_value uuid default null,
  media_uri_value text default null,
  source_activity_id_value uuid default null,
  shared_entity_type_value text default null,
  shared_entity_id_value uuid default null,
  shared_entity_title_value text default null,
  shared_entity_image_value text default null,
  shared_entity_meta_value text default null,
  client_message_id_value uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if client_message_id_value is null then
    raise exception 'A valid message attempt ID is required' using errcode = '22023';
  end if;
  return public.send_beta_synthetic_profile_message(
    profile_id_value, body_value, message_type_value, media_asset_id_value, media_uri_value,
    source_activity_id_value, shared_entity_type_value, shared_entity_id_value,
    shared_entity_title_value, shared_entity_image_value, shared_entity_meta_value, client_message_id_value
  );
end;
$$;

revoke all on function public.send_beta_synthetic_profile_message(uuid, text, text, uuid, text, uuid, text, uuid, text, text, text, uuid) from public, anon;
revoke all on function public.send_beta_synthetic_profile_message_v2(uuid, text, text, uuid, text, uuid, text, uuid, text, text, text, uuid) from public, anon;
grant execute on function public.send_beta_synthetic_profile_message(uuid, text, text, uuid, text, uuid, text, uuid, text, text, text, uuid) to authenticated;
grant execute on function public.send_beta_synthetic_profile_message_v2(uuid, text, text, uuid, text, uuid, text, uuid, text, text, text, uuid) to authenticated;

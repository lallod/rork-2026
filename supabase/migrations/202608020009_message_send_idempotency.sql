alter table public.messages
  add column if not exists client_message_id uuid;

create unique index if not exists messages_sender_client_message_unique_idx
  on public.messages (sender_id, client_message_id)
  where client_message_id is not null;

create unique index if not exists message_attachments_message_unique_idx
  on public.message_attachments (message_id);

create or replace function public.send_message_idempotent(
  target_user_id uuid,
  message_client_id uuid,
  message_body text,
  message_kind_value text,
  message_media_asset_id uuid,
  message_media_uri text,
  shared_entity_type_value text,
  shared_entity_id_value uuid,
  shared_entity_title_value text,
  shared_entity_image_value text,
  shared_entity_meta_value jsonb,
  attachment_storage_path text,
  attachment_media_url text,
  attachment_media_type text
)
returns public.messages
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  target_conversation_id uuid;
  normalized_message_kind public.message_kind;
  saved_message public.messages%rowtype;
  saved_attachment public.message_attachments%rowtype;
begin
  if current_user_id is null then
    raise exception 'Authentication is required.' using errcode = '42501';
  end if;

  if target_user_id is null or target_user_id = current_user_id then
    raise exception 'A different recipient is required.' using errcode = '22023';
  end if;

  if message_client_id is null then
    raise exception 'A client message id is required.' using errcode = '22023';
  end if;

  if message_body is null or btrim(message_body) = '' then
    raise exception 'Message body is required.' using errcode = '22023';
  end if;

  begin
    normalized_message_kind := coalesce(nullif(btrim(message_kind_value), ''), 'text')::public.message_kind;
  exception
    when invalid_text_representation then
      raise exception 'Unsupported message type.' using errcode = '22023';
  end;

  target_conversation_id := public.create_dating_conversation(target_user_id);
  if target_conversation_id is null
    or not public.can_send_message_to_conversation(target_conversation_id, current_user_id)
  then
    raise exception 'Conversation is not available.' using errcode = '42501';
  end if;

  insert into public.messages (
    conversation_id,
    sender_id,
    body,
    message_type,
    media_asset_id,
    media_uri,
    shared_entity_type,
    shared_entity_id,
    shared_entity_title,
    shared_entity_image,
    shared_entity_meta,
    client_message_id
  )
  values (
    target_conversation_id,
    current_user_id,
    message_body,
    normalized_message_kind,
    message_media_asset_id,
    message_media_uri,
    shared_entity_type_value,
    shared_entity_id_value,
    shared_entity_title_value,
    shared_entity_image_value,
    coalesce(shared_entity_meta_value, '{}'::jsonb),
    message_client_id
  )
  on conflict (sender_id, client_message_id) where client_message_id is not null
  do nothing
  returning * into saved_message;

  if saved_message.id is null then
    select m.*
    into saved_message
    from public.messages m
    where m.sender_id = current_user_id
      and m.client_message_id = message_client_id;
  end if;

  if saved_message.id is null then
    raise exception 'Message could not be persisted.';
  end if;

  if saved_message.conversation_id is distinct from target_conversation_id
    or saved_message.body is distinct from message_body
    or saved_message.message_type is distinct from normalized_message_kind
    or saved_message.media_asset_id is distinct from message_media_asset_id
    or saved_message.media_uri is distinct from message_media_uri
    or saved_message.shared_entity_type is distinct from shared_entity_type_value
    or saved_message.shared_entity_id is distinct from shared_entity_id_value
    or saved_message.shared_entity_title is distinct from shared_entity_title_value
    or saved_message.shared_entity_image is distinct from shared_entity_image_value
    or saved_message.shared_entity_meta is distinct from coalesce(shared_entity_meta_value, '{}'::jsonb)
  then
    raise exception 'Client message id was already used for different content.' using errcode = '22023';
  end if;

  if message_media_asset_id is not null
    or message_media_uri is not null
    or attachment_storage_path is not null
    or attachment_media_url is not null
  then
    insert into public.message_attachments (
      message_id,
      media_asset_id,
      storage_path,
      media_url,
      media_type
    )
    values (
      saved_message.id,
      message_media_asset_id,
      attachment_storage_path,
      attachment_media_url,
      coalesce(nullif(btrim(attachment_media_type), ''), 'image')
    )
    on conflict (message_id) do nothing
    returning * into saved_attachment;

    if saved_attachment.id is null then
      select ma.*
      into saved_attachment
      from public.message_attachments ma
      where ma.message_id = saved_message.id;
    end if;

    if saved_attachment.id is null
      or saved_attachment.media_asset_id is distinct from message_media_asset_id
      or saved_attachment.storage_path is distinct from attachment_storage_path
      or saved_attachment.media_url is distinct from attachment_media_url
      or saved_attachment.media_type is distinct from coalesce(nullif(btrim(attachment_media_type), ''), 'image')
      or saved_attachment.deleted_at is not null
    then
      raise exception 'Client message id was already used for a different attachment.' using errcode = '22023';
    end if;
  end if;

  return saved_message;
end;
$$;

revoke all on function public.send_message_idempotent(uuid, uuid, text, text, uuid, text, text, uuid, text, text, jsonb, text, text, text) from public;
revoke all on function public.send_message_idempotent(uuid, uuid, text, text, uuid, text, text, uuid, text, text, jsonb, text, text, text) from anon;
grant execute on function public.send_message_idempotent(uuid, uuid, text, text, uuid, text, text, uuid, text, text, jsonb, text, text, text) to authenticated;

comment on function public.send_message_idempotent(uuid, uuid, text, text, uuid, text, text, uuid, text, text, jsonb, text, text, text)
  is 'Atomically creates one message and optional attachment for a durable sender-scoped client id.';

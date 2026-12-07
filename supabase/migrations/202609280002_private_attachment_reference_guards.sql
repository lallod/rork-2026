-- Bind private media metadata to its actual owner folder. Existing rows are not rewritten.
create or replace function public.guard_private_media_storage_reference()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.bucket in ('message-media', 'reports-media') and (
    new.external_url is not null
    or new.storage_path is null
    or split_part(new.storage_path, '/', 1) is distinct from new.owner_id::text
    or new.storage_path !~ '^[^/]+/.+'
    or new.storage_path ~ '(^|/)\.{1,2}(/|$)|[\\%?#]'
    or new.storage_path like '%//%'
  ) then
    raise exception 'Private media must use its owner storage folder.' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger media_assets_private_storage_reference_guard
before insert or update of owner_id, bucket, storage_path, external_url on public.media_assets
for each row execute function public.guard_private_media_storage_reference();

-- Cover direct table inserts too; the RPC must not be the only ownership boundary.
create or replace function public.guard_message_media_reference()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null then return new; end if;
  if new.media_uri is not null then
    raise exception 'Private messages require an owned media asset, not a raw media URL.' using errcode = '42501';
  end if;
  if new.media_asset_id is not null and not exists (
    select 1 from public.media_assets asset
    where asset.id = new.media_asset_id and asset.owner_id = new.sender_id
      and asset.bucket = 'message-media' and asset.external_url is null
      and split_part(asset.storage_path, '/', 1) = new.sender_id::text
      and asset.status in ('pending', 'approved') and asset.deleted_at is null
  ) then
    raise exception 'Message media must be an available message upload owned by the sender.' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger messages_private_media_reference_guard
before insert or update of sender_id, media_asset_id, media_uri, deleted_at on public.messages
for each row execute function public.guard_message_media_reference();

create or replace function public.guard_message_attachment_visible_target()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null then return new; end if;
  if not public.is_visible_message_for_secondary_activity(new.message_id) then
    raise exception 'Message attachment target is not visible.';
  end if;
  if new.media_url is not null or (
    new.media_asset_id is null and new.storage_path is not null
  ) then
    raise exception 'Message attachments require an owned media asset, not raw aliases.' using errcode = '42501';
  end if;
  if new.media_asset_id is not null and not exists (
    select 1 from public.media_assets asset join public.messages message on message.id = new.message_id
    where asset.id = new.media_asset_id and asset.owner_id = message.sender_id
      and message.media_asset_id = asset.id and message.media_uri is null
      and asset.bucket = 'message-media' and asset.external_url is null
      and split_part(asset.storage_path, '/', 1) = asset.owner_id::text
      and (new.storage_path is null or new.storage_path = asset.storage_path)
      and asset.status in ('pending', 'approved') and asset.deleted_at is null
      and public.is_real_active_profile(asset.owner_id)
  ) then
    raise exception 'Message attachment must match the sender-owned message upload.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger message_attachments_visible_target_guard on public.message_attachments;
create trigger message_attachments_visible_target_guard
before insert or update of message_id, media_asset_id, storage_path, media_url, deleted_at on public.message_attachments
for each row execute function public.guard_message_attachment_visible_target();

-- Public profile visibility must never make private attachment metadata public.
create policy media_private_attachment_read_guard on public.media_assets
as restrictive for select to anon, authenticated
using (
  bucket is null or bucket not in ('message-media', 'reports-media')
  or owner_id = (select auth.uid()) or public.is_admin()
  or (
    bucket = 'message-media' and deleted_at is null and status in ('pending', 'approved')
    and external_url is null and split_part(storage_path, '/', 1) = owner_id::text
    and exists (
      select 1 from public.message_attachments attachment
      join public.messages message on message.id = attachment.message_id
      where attachment.media_asset_id = media_assets.id and attachment.deleted_at is null
        and (attachment.storage_path is null or attachment.storage_path = media_assets.storage_path)
        and attachment.media_url is null and message.media_asset_id = media_assets.id
        and message.media_uri is null and message.deleted_at is null
        and public.can_access_conversation(message.conversation_id, (select auth.uid()))
    )
  )
);

-- Also deny pre-existing forged references; owner upload/retry access is preserved.
create policy storage_message_reference_guard on storage.objects
as restrictive for select to anon, authenticated
using (
  bucket_id <> 'message-media' or (storage.foldername(name))[1] = (select auth.uid())::text
  or exists (
    select 1 from public.media_assets asset
    join public.message_attachments attachment on attachment.media_asset_id = asset.id
    join public.messages message on message.id = attachment.message_id
    where asset.bucket = 'message-media' and asset.storage_path = storage.objects.name
      and asset.owner_id::text = (storage.foldername(storage.objects.name))[1]
      and asset.owner_id = message.sender_id and asset.external_url is null
      and asset.status in ('pending', 'approved') and asset.deleted_at is null
      and attachment.deleted_at is null and attachment.media_url is null
      and (attachment.storage_path is null or attachment.storage_path = asset.storage_path)
      and message.media_asset_id = asset.id and message.media_uri is null and message.deleted_at is null
      and public.can_access_conversation(message.conversation_id, (select auth.uid()))
  )
);

revoke all on function public.guard_private_media_storage_reference() from public, anon, authenticated, service_role;
revoke all on function public.guard_message_media_reference() from public, anon, authenticated, service_role;

notify pgrst, 'reload schema';

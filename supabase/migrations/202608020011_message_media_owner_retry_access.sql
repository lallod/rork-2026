drop policy if exists "storage_message_media_read_conversation_member" on storage.objects;
create policy "storage_message_media_read_conversation_member" on storage.objects
for select using (
  bucket_id = 'message-media'
  and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or exists (
      select 1
      from public.media_assets asset
      join public.message_attachments attachment on attachment.media_asset_id = asset.id
      join public.messages message on message.id = attachment.message_id
      join public.conversation_members member on member.conversation_id = message.conversation_id
      where asset.bucket = 'message-media'
        and asset.storage_path = storage.objects.name
        and asset.deleted_at is null
        and attachment.deleted_at is null
        and message.deleted_at is null
        and member.user_id = (select auth.uid())
    )
  )
);

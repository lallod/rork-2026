-- Chat attachments are private. They are readable only by members of the related conversation.

update storage.buckets
set public = false
where id = 'message-media';

drop policy if exists "storage_public_read_app_media" on storage.objects;
create policy "storage_public_read_app_media" on storage.objects
for select using (bucket_id in ('profile-photos', 'post-media', 'story-media', 'service-media', 'event-media'));

drop policy if exists "media_select_message_member" on public.media_assets;
create policy "media_select_message_member" on public.media_assets
for select using (
  bucket = 'message-media'
  and deleted_at is null
  and exists (
    select 1
    from public.message_attachments ma
    join public.messages m on m.id = ma.message_id
    join public.conversation_members cm on cm.conversation_id = m.conversation_id
    where ma.media_asset_id = media_assets.id
      and ma.deleted_at is null
      and m.deleted_at is null
      and cm.user_id = (select auth.uid())
  )
);

drop policy if exists "storage_message_media_read_conversation_member" on storage.objects;
create policy "storage_message_media_read_conversation_member" on storage.objects
for select using (
  bucket_id = 'message-media'
  and exists (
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
);

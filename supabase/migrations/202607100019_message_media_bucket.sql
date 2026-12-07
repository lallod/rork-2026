alter type public.media_bucket add value if not exists 'message-media';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  (
    'message-media',
    'message-media',
    true,
    10485760,
    array['image/jpeg', 'image/png', 'image/webp', 'audio/mp4', 'audio/x-m4a', 'audio/webm', 'audio/wav', 'audio/mpeg', 'audio/aac']
  )
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "storage_public_read_app_media" on storage.objects;
create policy "storage_public_read_app_media" on storage.objects
for select using (bucket_id in ('profile-photos', 'post-media', 'story-media', 'service-media', 'event-media', 'message-media'));

drop policy if exists "storage_user_insert_own_folder" on storage.objects;
create policy "storage_user_insert_own_folder" on storage.objects
for insert with check (
  auth.uid() is not null
  and bucket_id in ('profile-photos', 'post-media', 'story-media', 'service-media', 'event-media', 'reports-media', 'message-media')
  and (storage.foldername(name))[1] = auth.uid()::text
);

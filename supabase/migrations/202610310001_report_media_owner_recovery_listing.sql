-- Interrupted uploads need their existing object metadata before media_assets
-- is committed. Listing must not grant downloads, signed URLs or other reads.
create policy storage_report_media_list_own
on storage.objects
for select
to authenticated
using (
  bucket_id = 'reports-media'
  and storage.allow_only_operation('object.list')
  and owner_id = (select auth.uid()::text)
  and (storage.foldername(name))[1] = (select auth.uid()::text)
);

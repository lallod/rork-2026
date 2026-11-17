-- Verification selfies remain private even when their media status is approved.
create policy media_verification_metadata_read_guard on public.media_assets
as restrictive for select using (
  bucket is null or bucket <> 'verification-media'
  or owner_id = (select auth.uid()) or public.is_admin()
);

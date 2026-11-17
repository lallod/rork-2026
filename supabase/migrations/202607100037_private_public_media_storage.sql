-- Public app media buckets should not expose files by permanent public URL.
-- The app now uses signed URLs; storage reads mirror visible production content.

update storage.buckets
set public = false
where id in ('profile-photos', 'post-media', 'story-media', 'service-media', 'event-media');

drop policy if exists "storage_public_read_app_media" on storage.objects;
create policy "storage_public_read_app_media" on storage.objects
for select using (
  bucket_id in ('profile-photos', 'post-media', 'story-media', 'service-media', 'event-media')
  and (
    public.is_admin()
    or (select auth.uid())::text = (storage.foldername(name))[1]
    or exists (
      select 1
      from public.media_assets ma
      where ma.bucket::text = bucket_id
        and ma.storage_path = name
        and ma.deleted_at is null
        and ma.status = 'approved'
        and (
          (
            bucket_id = 'profile-photos'
            and exists (
              select 1
              from public.profile_photos pp
              where (pp.media_asset_id = ma.id or pp.storage_path = name)
                and pp.status = 'approved'
                and pp.deleted_at is null
                and public.is_public_dating_profile(pp.user_id)
            )
          )
          or (
            bucket_id = 'post-media'
            and exists (
              select 1
              from public.post_media pm
              join public.posts p on p.id = pm.post_id
              where pm.media_asset_id = ma.id
                and pm.deleted_at is null
                and p.status = 'approved'
                and p.deleted_at is null
                and public.is_active_profile(p.author_id)
            )
          )
          or (
            bucket_id = 'story-media'
            and exists (
              select 1
              from public.stories s
              where s.media_asset_id = ma.id
                and s.status = 'approved'
                and s.deleted_at is null
                and s.expires_at > now()
                and public.is_active_profile(s.author_id)
            )
          )
          or (
            bucket_id = 'service-media'
            and (
              exists (
                select 1
                from public.service_providers sp
                join public.service_listings sl on sl.provider_id = sp.id
                where ma.id in (sp.profile_media_asset_id, sp.cover_media_asset_id)
                  and sp.status = 'approved'
                  and sp.deleted_at is null
                  and sl.status = 'active'
                  and public.is_real_active_profile(sp.owner_id)
              )
              or exists (
                select 1
                from public.service_gallery sg
                join public.services s on s.id = sg.service_id
                join public.service_providers sp on sp.id = s.provider_id
                join public.service_listings sl on sl.provider_id = sp.id
                where sg.media_asset_id = ma.id
                  and s.status = 'approved'
                  and s.deleted_at is null
                  and sp.status = 'approved'
                  and sp.deleted_at is null
                  and sl.status = 'active'
                  and public.is_real_active_profile(sp.owner_id)
              )
            )
          )
          or (
            bucket_id = 'event-media'
            and exists (
              select 1
              from public.events e
              where e.cover_media_asset_id = ma.id
                and e.status = 'approved'
                and e.deleted_at is null
                and public.is_real_active_profile(e.organizer_id)
            )
          )
        )
    )
  )
);

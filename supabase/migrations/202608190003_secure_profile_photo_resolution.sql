-- Resolve only the media variant an authenticated viewer is allowed to see.
-- V2 Storage objects are readable directly only by their owner or an admin;
-- the resolver Edge Function signs the server-approved path.

create or replace function public.resolve_profile_photo_media(
  photo_ids_value uuid[],
  requested_kind_value public.media_variant_kind default 'card'
)
returns table(
  profile_photo_id uuid,
  owner_id uuid,
  access_level text,
  variant_kind text,
  bucket text,
  storage_path text,
  external_url text,
  mime_type text,
  pixel_width integer,
  pixel_height integer,
  can_request_access boolean
)
language sql
stable
security definer
set search_path = public
as $$
  with requested as (
    select distinct photo_id, ordinal_position
    from unnest(coalesce(photo_ids_value, array[]::uuid[])) with ordinality
      as input(photo_id, ordinal_position)
    where photo_id is not null
    order by ordinal_position
    limit 50
  ), eligible as (
    select
      photo.id as profile_photo_id,
      photo.user_id as owner_id,
      asset.id as media_asset_id,
      asset.bucket::text as asset_bucket,
      asset.storage_path as asset_storage_path,
      asset.external_url as asset_external_url,
      asset.mime_type as asset_mime_type,
      asset.pixel_width as asset_pixel_width,
      asset.pixel_height as asset_pixel_height,
      public.profile_photo_access_level(photo.user_id, auth.uid()) as access_level,
      coalesce(
        settings.visibility_mode,
        'visible'::public.profile_photo_visibility_mode
      ) as visibility_mode,
      requested.ordinal_position
    from requested
    join public.profile_photos photo on photo.id = requested.photo_id
    join public.media_assets asset on asset.id = photo.media_asset_id
    left join public.profile_photo_privacy_settings settings on settings.user_id = photo.user_id
    where photo.deleted_at is null
      and asset.deleted_at is null
      and (
        photo.user_id = auth.uid()
        or public.is_admin()
        or (photo.status = 'approved' and asset.status = 'approved')
      )
  )
  select
    eligible.profile_photo_id,
    eligible.owner_id,
    eligible.access_level,
    case
      when variant_row.id is not null then variant_row.kind::text
      when eligible.access_level = 'full' then 'legacy'
      else 'unavailable'
    end as variant_kind,
    coalesce(variant_row.bucket::text, eligible.asset_bucket) as bucket,
    case
      when variant_row.id is not null then variant_row.storage_path
      when eligible.access_level = 'full' then eligible.asset_storage_path
      else null
    end as storage_path,
    case
      when variant_row.id is not null then variant_row.external_url
      when eligible.access_level = 'full' then eligible.asset_external_url
      else null
    end as external_url,
    coalesce(variant_row.mime_type, eligible.asset_mime_type) as mime_type,
    coalesce(variant_row.pixel_width, eligible.asset_pixel_width) as pixel_width,
    coalesce(variant_row.pixel_height, eligible.asset_pixel_height) as pixel_height,
    eligible.access_level = 'blur'
      and eligible.visibility_mode = 'blur_until_approved' as can_request_access
  from eligible
  left join lateral (
    select variant.*
    from public.media_variants variant
    where variant.media_asset_id = eligible.media_asset_id
      and variant.deleted_at is null
      and variant.kind = case
        when eligible.access_level = 'blur' then 'blur'::public.media_variant_kind
        else requested_kind_value
      end
    limit 1
  ) variant_row on true
  where eligible.access_level <> 'none'
  order by eligible.ordinal_position;
$$;

create or replace function public.set_my_profile_photo_visibility(
  visibility_mode_value public.profile_photo_visibility_mode
)
returns public.profile_photo_privacy_settings
language plpgsql
security definer
set search_path = public
as $$
declare
  owner_user_id uuid := auth.uid();
  active_photo_count integer;
  protected_photo_count integer;
  settings_row public.profile_photo_privacy_settings;
begin
  if owner_user_id is null then
    raise exception 'Authentication required.';
  end if;

  if visibility_mode_value <> 'visible' then
    if not public.media_feature_enabled('photo_blur_enabled') then
      raise exception 'Private photo blur is not available yet.';
    end if;

    select count(*)
    into active_photo_count
    from public.profile_photos photo
    where photo.user_id = owner_user_id
      and photo.deleted_at is null;

    select count(*)
    into protected_photo_count
    from public.profile_photos photo
    where photo.user_id = owner_user_id
      and photo.deleted_at is null
      and exists (
        select 1
        from public.media_variants variant
        where variant.media_asset_id = photo.media_asset_id
          and variant.kind = 'blur'
          and variant.deleted_at is null
      );

    if active_photo_count = 0 or protected_photo_count <> active_photo_count then
      raise exception 'All active profile photos need a secure blur variant first.';
    end if;
  end if;

  insert into public.profile_photo_privacy_settings (user_id, visibility_mode)
  values (owner_user_id, visibility_mode_value)
  on conflict (user_id) do update set
    visibility_mode = excluded.visibility_mode,
    updated_at = now()
  returning * into settings_row;

  return settings_row;
end;
$$;

drop policy if exists "storage_public_read_app_media" on storage.objects;
create policy "storage_public_read_app_media" on storage.objects
for select using (
  bucket_id in ('profile-photos', 'post-media', 'story-media', 'service-media', 'event-media')
  and (
    public.is_admin()
    or (select auth.uid())::text = (storage.foldername(name))[1]
    or exists (
      select 1
      from public.media_assets media
      where media.bucket::text = bucket_id
        and media.storage_path = name
        and media.deleted_at is null
        and media.status = 'approved'
        and (
          (
            bucket_id = 'profile-photos'
            and (storage.foldername(name))[2] is distinct from 'v2'
            and exists (
              select 1
              from public.profile_photos photo
              where (photo.media_asset_id = media.id or photo.storage_path = name)
                and photo.status = 'approved'
                and photo.deleted_at is null
                and public.is_public_dating_profile(photo.user_id)
            )
          )
          or (
            bucket_id = 'post-media'
            and exists (
              select 1
              from public.post_media post_media
              join public.posts post on post.id = post_media.post_id
              where post_media.media_asset_id = media.id
                and post_media.deleted_at is null
                and post.status = 'approved'
                and post.deleted_at is null
                and public.is_active_profile(post.author_id)
            )
          )
          or (
            bucket_id = 'story-media'
            and exists (
              select 1
              from public.stories story
              where story.media_asset_id = media.id
                and story.status = 'approved'
                and story.deleted_at is null
                and story.expires_at > now()
                and public.is_active_profile(story.author_id)
            )
          )
          or (
            bucket_id = 'service-media'
            and (
              exists (
                select 1
                from public.service_providers provider
                join public.service_listings listing on listing.provider_id = provider.id
                where media.id in (provider.profile_media_asset_id, provider.cover_media_asset_id)
                  and provider.status = 'approved'
                  and provider.deleted_at is null
                  and listing.status = 'active'
                  and public.is_real_active_profile(provider.owner_id)
              )
              or exists (
                select 1
                from public.service_gallery gallery
                join public.services service on service.id = gallery.service_id
                join public.service_providers provider on provider.id = service.provider_id
                join public.service_listings listing on listing.provider_id = provider.id
                where gallery.media_asset_id = media.id
                  and service.status = 'approved'
                  and service.deleted_at is null
                  and provider.status = 'approved'
                  and provider.deleted_at is null
                  and listing.status = 'active'
                  and public.is_real_active_profile(provider.owner_id)
              )
            )
          )
          or (
            bucket_id = 'event-media'
            and exists (
              select 1
              from public.events event_row
              where event_row.cover_media_asset_id = media.id
                and event_row.status = 'approved'
                and event_row.deleted_at is null
                and public.is_real_active_profile(event_row.organizer_id)
            )
          )
        )
    )
  )
);

revoke all on function public.resolve_profile_photo_media(uuid[], public.media_variant_kind) from public;
revoke all on function public.set_my_profile_photo_visibility(public.profile_photo_visibility_mode) from public;

grant execute on function public.resolve_profile_photo_media(uuid[], public.media_variant_kind) to authenticated;
grant execute on function public.set_my_profile_photo_visibility(public.profile_photo_visibility_mode) to authenticated;

notify pgrst, 'reload schema';

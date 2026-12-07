-- Bind content references to the uploader's intended storage namespace.
-- Existing rows are not rewritten; unrelated edits and cleanup remain possible.
create or replace function public.guard_content_media_storage_identity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.bucket in ('post-media', 'story-media', 'event-media', 'service-media', 'verification-media') and (
    new.external_url is not null
    or new.storage_path is null
    or split_part(new.storage_path, '/', 1) is distinct from new.owner_id::text
    or new.storage_path !~ '^[^/]+/.+'
    or new.storage_path ~ '(^|/)\.{1,2}(/|$)|[\\%?#]'
    or new.storage_path like '%//%'
  ) then
    raise exception 'Content media must use its owner storage folder.' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger media_assets_content_storage_identity_guard
before insert or update of owner_id, bucket, storage_path, external_url on public.media_assets
for each row execute function public.guard_content_media_storage_identity();

create or replace function public.guard_owned_content_media_reference()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  row_value jsonb := to_jsonb(new);
  owner_id_value uuid;
  asset_id_value uuid := nullif(row_value->>tg_argv[1], '')::uuid;
  expected_bucket public.media_bucket := tg_argv[2]::public.media_bucket;
begin
  -- Nullable references are also cleared by foreign-key deletion cleanup.
  if asset_id_value is null then return new; end if;
  if tg_op = 'UPDATE' then
    if row_value->tg_argv[1] is not distinct from to_jsonb(old)->tg_argv[1]
      and row_value->tg_argv[0] is not distinct from to_jsonb(old)->tg_argv[0]
      and (row_value->>'deleted_at' is not null or row_value->>'status' in ('hidden', 'deleted', 'rejected')) then
      return new;
    end if;
  end if;

  if tg_table_name = 'post_media' then
    select author_id into owner_id_value from public.posts where id = new.post_id;
  elsif tg_table_name = 'service_gallery' then
    select provider.owner_id into owner_id_value from public.services service
      join public.service_providers provider on provider.id = service.provider_id where service.id = new.service_id;
  else
    owner_id_value := nullif(row_value->>tg_argv[0], '')::uuid;
  end if;

  if owner_id_value is null or not exists (
    select 1 from public.media_assets asset
    where asset.id = asset_id_value and asset.owner_id = owner_id_value
      and asset.bucket = expected_bucket and asset.external_url is null
      and asset.deleted_at is null and asset.status in ('pending', 'approved')
      and split_part(asset.storage_path, '/', 1) = owner_id_value::text
      and asset.storage_path ~ '^[^/]+/.+'
      and asset.storage_path !~ '(^|/)\.{1,2}(/|$)|[\\%?#]'
      and asset.storage_path not like '%//%'
  ) then
    raise exception 'Content media must belong to its author and use the correct storage area.' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger post_media_owned_reference_guard
before insert or update of post_id, media_asset_id, deleted_at on public.post_media
for each row execute function public.guard_owned_content_media_reference('post_id', 'media_asset_id', 'post-media');

create trigger stories_owned_reference_guard
before insert or update of author_id, media_asset_id, status, deleted_at on public.stories
for each row execute function public.guard_owned_content_media_reference('author_id', 'media_asset_id', 'story-media');

create trigger events_owned_reference_guard
before insert or update of organizer_id, cover_media_asset_id, status, deleted_at on public.events
for each row execute function public.guard_owned_content_media_reference('organizer_id', 'cover_media_asset_id', 'event-media');

create trigger service_providers_cover_owned_reference_guard
before insert or update of owner_id, cover_media_asset_id, status, deleted_at on public.service_providers
for each row execute function public.guard_owned_content_media_reference('owner_id', 'cover_media_asset_id', 'service-media');

create trigger service_providers_profile_owned_reference_guard
before insert or update of owner_id, profile_media_asset_id, status, deleted_at on public.service_providers
for each row execute function public.guard_owned_content_media_reference('owner_id', 'profile_media_asset_id', 'service-media');

create trigger service_gallery_owned_reference_guard
before insert or update of service_id, media_asset_id on public.service_gallery
for each row execute function public.guard_owned_content_media_reference('service_id', 'media_asset_id', 'service-media');

create trigger profile_verifications_owned_reference_guard
before insert or update of user_id, selfie_media_asset_id, status, deleted_at on public.profile_verifications
for each row execute function public.guard_owned_content_media_reference('user_id', 'selfie_media_asset_id', 'verification-media');

revoke all on function public.guard_content_media_storage_identity() from public, anon, authenticated;
revoke all on function public.guard_owned_content_media_reference() from public, anon, authenticated;

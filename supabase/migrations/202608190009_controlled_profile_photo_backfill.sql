-- Audited, service-only conversion of active real-user profile photos to the
-- four-variant pipeline. Original objects are retained for operator review.

create table if not exists public.media_legacy_migrations (
  id uuid primary key default gen_random_uuid(),
  upload_id uuid not null unique,
  profile_photo_id uuid not null references public.profile_photos(id) on delete restrict,
  media_asset_id uuid not null references public.media_assets(id) on delete restrict,
  owner_id uuid not null references public.profiles(user_id) on delete restrict,
  old_bucket text not null,
  old_storage_path text not null,
  new_storage_path text not null,
  variants jsonb not null,
  status text not null default 'committed',
  old_object_state text not null default 'retained',
  old_object_review_after timestamptz not null default (now() + interval '30 days'),
  created_at timestamptz not null default now(),
  completed_at timestamptz not null default now(),
  constraint media_legacy_migrations_status_allowed check (
    status in ('committed', 'rolled_back')
  ),
  constraint media_legacy_migrations_old_object_state_allowed check (
    old_object_state in ('retained', 'reviewed', 'removed')
  ),
  constraint media_legacy_migrations_distinct_paths check (old_storage_path <> new_storage_path)
);

create unique index if not exists media_legacy_migrations_committed_photo_idx
  on public.media_legacy_migrations(profile_photo_id)
  where status = 'committed';

create index if not exists media_legacy_migrations_retained_review_idx
  on public.media_legacy_migrations(old_object_state, old_object_review_after)
  where status = 'committed' and old_object_state = 'retained';

alter table public.media_legacy_migrations enable row level security;

drop policy if exists "media_legacy_migrations_admin_read" on public.media_legacy_migrations;
create policy "media_legacy_migrations_admin_read" on public.media_legacy_migrations
for select using (public.is_admin());

create or replace function public.service_commit_profile_photo_legacy_migration(
  target_photo_id uuid,
  expected_old_storage_path text,
  migration_upload_id uuid,
  variants_value jsonb
)
returns table(
  migration_id uuid,
  profile_photo_id uuid,
  media_asset_id uuid,
  old_storage_path text,
  new_storage_path text,
  result text
)
language plpgsql
security definer
set search_path = public, storage
as $$
declare
  photo_record record;
  existing_migration record;
  variant_value jsonb;
  kind_value public.media_variant_kind;
  path_value text;
  expected_path text;
  mime_value text;
  bytes_value bigint;
  width_value integer;
  height_value integer;
  sha_value text;
  storage_bytes bigint;
  full_path text;
  full_bytes bigint;
  full_width integer;
  full_height integer;
  full_sha text;
  migration_id_value uuid;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Service role access required.';
  end if;
  if target_photo_id is null or migration_upload_id is null then
    raise exception 'Photo id and migration upload id are required.';
  end if;
  if nullif(trim(expected_old_storage_path), '') is null then
    raise exception 'Expected legacy Storage path is required.';
  end if;

  select migration.*
  into existing_migration
  from public.media_legacy_migrations migration
  where migration.profile_photo_id = target_photo_id
    and migration.upload_id = migration_upload_id
    and migration.status = 'committed'
  limit 1;

  if existing_migration.id is not null then
    return query select
      existing_migration.id::uuid,
      existing_migration.profile_photo_id::uuid,
      existing_migration.media_asset_id::uuid,
      existing_migration.old_storage_path::text,
      existing_migration.new_storage_path::text,
      'already_committed'::text;
    return;
  end if;

  select
    photo.id as photo_id,
    photo.user_id,
    photo.media_asset_id,
    photo.storage_path as photo_storage_path,
    photo.external_url as photo_external_url,
    profile.is_synthetic_user,
    profile.status as profile_status,
    asset.storage_path as asset_storage_path,
    asset.metadata as asset_metadata
  into photo_record
  from public.profile_photos photo
  join public.profiles profile on profile.user_id = photo.user_id
  join public.media_assets asset on asset.id = photo.media_asset_id
  where photo.id = target_photo_id
    and photo.deleted_at is null
    and profile.deleted_at is null
    and asset.deleted_at is null
  for update of photo, asset;

  if photo_record.photo_id is null then
    raise exception 'Active profile photo and media asset were not found.';
  end if;
  if photo_record.is_synthetic_user then
    raise exception 'Synthetic profile photos are excluded from legacy backfill.';
  end if;
  if photo_record.profile_status::text <> 'active' then
    raise exception 'Only active real-user profiles can be migrated.';
  end if;
  if photo_record.photo_external_url is not null then
    raise exception 'External URL profile photos are excluded from legacy backfill.';
  end if;
  if photo_record.photo_storage_path <> trim(expected_old_storage_path)
    or photo_record.asset_storage_path <> trim(expected_old_storage_path) then
    raise exception 'Legacy Storage path changed after preflight.';
  end if;
  if coalesce(photo_record.asset_metadata->>'pipelineVersion', '') = '2' then
    raise exception 'Profile photo already uses media pipeline v2.';
  end if;
  if exists (
    select 1 from public.media_variants variant
    where variant.media_asset_id = photo_record.media_asset_id
      and variant.deleted_at is null
  ) then
    raise exception 'Legacy media asset already has active variants.';
  end if;
  if jsonb_typeof(variants_value) <> 'array' or jsonb_array_length(variants_value) <> 4 then
    raise exception 'Exactly four profile photo variants are required.';
  end if;
  if (
    select count(distinct item->>'kind')
    from jsonb_array_elements(variants_value) item
  ) <> 4 then
    raise exception 'Profile photo variants must contain four unique kinds.';
  end if;

  for variant_value in select value from jsonb_array_elements(variants_value)
  loop
    begin
      kind_value := (variant_value->>'kind')::public.media_variant_kind;
      path_value := trim(coalesce(variant_value->>'storagePath', ''));
      mime_value := lower(trim(coalesce(variant_value->>'mimeType', '')));
      bytes_value := (variant_value->>'byteSize')::bigint;
      width_value := (variant_value->>'pixelWidth')::integer;
      height_value := (variant_value->>'pixelHeight')::integer;
      sha_value := lower(trim(coalesce(variant_value->>'contentSha256', '')));
    exception
      when others then
        raise exception 'Profile photo variant metadata is invalid.';
    end;

    expected_path := format(
      '%s/v2/%s/%s.jpg',
      photo_record.user_id,
      migration_upload_id,
      kind_value::text
    );
    if path_value <> expected_path then
      raise exception 'Profile photo variant path is invalid for %.', kind_value;
    end if;
    if mime_value <> 'image/jpeg' then
      raise exception 'Profile photo variants must be JPEG images.';
    end if;
    if sha_value !~ '^[a-f0-9]{64}$' then
      raise exception 'Profile photo variant checksum is invalid.';
    end if;
    if bytes_value < 1 or bytes_value > 1048576 then
      raise exception 'Profile photo variant size is outside the allowed range.';
    end if;
    if width_value < 1 or height_value < 1 then
      raise exception 'Profile photo variant dimensions are invalid.';
    end if;

    if kind_value = 'full' then
      if greatest(width_value, height_value) > 1440 or greatest(width_value, height_value) < 320 then
        raise exception 'Full profile photo must have a longest edge between 320 and 1440 pixels.';
      end if;
      full_path := path_value;
      full_bytes := bytes_value;
      full_width := width_value;
      full_height := height_value;
      full_sha := sha_value;
    elsif kind_value = 'card' then
      if greatest(width_value, height_value) > 720 or bytes_value > 524288 then
        raise exception 'Card profile photo exceeds its size budget.';
      end if;
    elsif kind_value = 'avatar' then
      if greatest(width_value, height_value) > 256 or bytes_value > 196608 then
        raise exception 'Avatar profile photo exceeds its size budget.';
      end if;
    elsif kind_value = 'blur' then
      if greatest(width_value, height_value) > 48 or bytes_value > 65536 then
        raise exception 'Blur profile photo exceeds its privacy budget.';
      end if;
    end if;

    select case
      when coalesce(object_row.metadata->>'size', '') ~ '^[0-9]+$'
        then (object_row.metadata->>'size')::bigint
      else null
    end
    into storage_bytes
    from storage.objects object_row
    where object_row.bucket_id = 'profile-photos'
      and object_row.name = path_value;

    if not found then
      raise exception 'Uploaded Storage object is missing for %.', kind_value;
    end if;
    if storage_bytes is not null and storage_bytes <> bytes_value then
      raise exception 'Uploaded Storage object size does not match metadata for %.', kind_value;
    end if;
  end loop;

  if full_path is null or full_bytes is null then
    raise exception 'A complete full profile photo variant is required.';
  end if;

  insert into public.media_legacy_migrations (
    upload_id,
    profile_photo_id,
    media_asset_id,
    owner_id,
    old_bucket,
    old_storage_path,
    new_storage_path,
    variants,
    status,
    old_object_state,
    old_object_review_after
  ) values (
    migration_upload_id,
    photo_record.photo_id,
    photo_record.media_asset_id,
    photo_record.user_id,
    'profile-photos',
    photo_record.photo_storage_path,
    full_path,
    variants_value,
    'committed',
    'retained',
    now() + interval '30 days'
  )
  returning id into migration_id_value;

  update public.media_assets
  set
    storage_path = full_path,
    external_url = null,
    mime_type = 'image/jpeg',
    byte_size = full_bytes,
    content_sha256 = full_sha,
    pixel_width = full_width,
    pixel_height = full_height,
    processing_status = 'ready',
    processing_error = null,
    processed_at = now(),
    metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
      'pipelineVersion', 2,
      'uploadId', migration_upload_id,
      'source', 'legacy_backfill',
      'legacyStoragePath', photo_record.photo_storage_path,
      'legacyMigrationId', migration_id_value
    )
  where id = photo_record.media_asset_id;

  for variant_value in select value from jsonb_array_elements(variants_value)
  loop
    insert into public.media_variants (
      media_asset_id,
      kind,
      bucket,
      storage_path,
      mime_type,
      byte_size,
      pixel_width,
      pixel_height,
      content_sha256
    ) values (
      photo_record.media_asset_id,
      (variant_value->>'kind')::public.media_variant_kind,
      'profile-photos'::public.media_bucket,
      variant_value->>'storagePath',
      'image/jpeg',
      (variant_value->>'byteSize')::bigint,
      (variant_value->>'pixelWidth')::integer,
      (variant_value->>'pixelHeight')::integer,
      lower(variant_value->>'contentSha256')
    );
  end loop;

  update public.profile_photos
  set storage_path = full_path, external_url = null
  where id = photo_record.photo_id;

  insert into public.media_processing_jobs (
    media_asset_id,
    owner_id,
    upload_id,
    status,
    completed_at
  ) values (
    photo_record.media_asset_id,
    photo_record.user_id,
    migration_upload_id,
    'completed',
    now()
  )
  on conflict (owner_id, upload_id) do update set
    media_asset_id = excluded.media_asset_id,
    status = 'completed',
    completed_at = now(),
    last_error = null,
    updated_at = now();

  return query select
    migration_id_value,
    photo_record.photo_id::uuid,
    photo_record.media_asset_id::uuid,
    photo_record.photo_storage_path::text,
    full_path::text,
    'committed'::text;
end;
$$;

create or replace function public.admin_media_legacy_migration_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, storage
as $$
declare
  result_value jsonb;
begin
  if not public.is_admin() then
    raise exception 'Admin access required.';
  end if;

  select jsonb_build_object(
    'eligibleRealLegacy', (
      select count(*)
      from public.profile_photos photo
      join public.profiles profile on profile.user_id = photo.user_id
      join public.media_assets asset on asset.id = photo.media_asset_id
      where photo.deleted_at is null
        and profile.deleted_at is null
        and profile.status::text = 'active'
        and profile.is_synthetic_user = false
        and photo.external_url is null
        and photo.storage_path is not null
        and asset.deleted_at is null
        and coalesce(asset.metadata->>'pipelineVersion', '') <> '2'
    ),
    'committed', (
      select count(*) from public.media_legacy_migrations migration where migration.status = 'committed'
    ),
    'retainedOriginals', (
      select count(*)
      from public.media_legacy_migrations migration
      where migration.status = 'committed' and migration.old_object_state = 'retained'
    ),
    'retainedOriginalBytes', (
      select coalesce(sum(
        case
          when coalesce(object_row.metadata->>'size', '') ~ '^[0-9]+$'
            then (object_row.metadata->>'size')::bigint
          else 0
        end
      ), 0)
      from public.media_legacy_migrations migration
      join storage.objects object_row
        on object_row.bucket_id = migration.old_bucket
       and object_row.name = migration.old_storage_path
      where migration.status = 'committed' and migration.old_object_state = 'retained'
    ),
    'reviewDue', (
      select count(*)
      from public.media_legacy_migrations migration
      where migration.status = 'committed'
        and migration.old_object_state = 'retained'
        and migration.old_object_review_after <= now()
    )
  ) into result_value;

  return result_value;
end;
$$;

revoke all on table public.media_legacy_migrations from anon, authenticated;
grant select on table public.media_legacy_migrations to authenticated;

revoke all on function public.service_commit_profile_photo_legacy_migration(uuid, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.service_commit_profile_photo_legacy_migration(uuid, text, uuid, jsonb) to service_role;
revoke all on function public.admin_media_legacy_migration_status() from public, anon;
grant execute on function public.admin_media_legacy_migration_status() to authenticated;

notify pgrst, 'reload schema';

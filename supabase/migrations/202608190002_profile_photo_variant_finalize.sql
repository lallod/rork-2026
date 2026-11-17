-- Atomically finalize a four-file profile photo upload after Storage has all
-- immutable variants. The raw camera/library file is never persisted.

create or replace function public.finalize_profile_photo_variant_upload(
  upload_id_value uuid,
  sort_order_value integer,
  is_primary_value boolean,
  variants_value jsonb
)
returns table(
  profile_photo_id uuid,
  media_asset_id uuid,
  storage_path text,
  moderation_status public.moderation_status
)
language plpgsql
security definer
set search_path = public, storage
as $$
declare
  owner_user_id uuid := auth.uid();
  variant_value jsonb;
  kind_value public.media_variant_kind;
  path_value text;
  mime_value text;
  bytes_value bigint;
  width_value integer;
  height_value integer;
  sha_value text;
  expected_path text;
  kind_count integer := 0;
  full_path text;
  full_bytes bigint;
  full_width integer;
  full_height integer;
  full_sha text;
  asset_id_value uuid;
  photo_id_value uuid;
  status_value public.moderation_status;
  existing_photo record;
begin
  if owner_user_id is null then
    raise exception 'Authentication required.';
  end if;
  if upload_id_value is null then
    raise exception 'A valid upload id is required.';
  end if;
  if sort_order_value < 0 or sort_order_value > 5 then
    raise exception 'Profile photo sort order must be between 0 and 5.';
  end if;
  if jsonb_typeof(variants_value) <> 'array' or jsonb_array_length(variants_value) <> 4 then
    raise exception 'Exactly four profile photo variants are required.';
  end if;

  full_path := format('%s/v2/%s/full.jpg', owner_user_id, upload_id_value);

  select
    photo.id as profile_photo_id,
    asset.id as media_asset_id,
    photo.storage_path,
    photo.status
  into existing_photo
  from public.media_assets asset
  join public.profile_photos photo on photo.media_asset_id = asset.id
  where asset.owner_id = owner_user_id
    and asset.bucket = 'profile-photos'::public.media_bucket
    and asset.storage_path = full_path
    and asset.deleted_at is null
    and photo.deleted_at is null
  limit 1;

  if existing_photo.profile_photo_id is not null then
    return query select
      existing_photo.profile_photo_id::uuid,
      existing_photo.media_asset_id::uuid,
      existing_photo.storage_path::text,
      existing_photo.status::public.moderation_status;
    return;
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

    expected_path := format('%s/v2/%s/%s.jpg', owner_user_id, upload_id_value, kind_value::text);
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

    if not exists (
      select 1
      from storage.objects object_row
      where object_row.bucket_id = 'profile-photos'
        and object_row.name = path_value
    ) then
      raise exception 'Uploaded Storage object is missing for %.', kind_value;
    end if;

    kind_count := kind_count + 1;
  end loop;

  if kind_count <> 4 or full_path is null or full_bytes is null then
    raise exception 'Complete profile photo variants are required.';
  end if;

  status_value := case
    when public.media_feature_enabled('media_moderation_pending') then 'pending'::public.moderation_status
    else 'approved'::public.moderation_status
  end;

  insert into public.media_assets (
    owner_id,
    bucket,
    storage_path,
    mime_type,
    byte_size,
    status,
    content_sha256,
    pixel_width,
    pixel_height,
    processing_status,
    processed_at,
    metadata
  ) values (
    owner_user_id,
    'profile-photos'::public.media_bucket,
    full_path,
    'image/jpeg',
    full_bytes,
    status_value,
    full_sha,
    full_width,
    full_height,
    'ready',
    now(),
    jsonb_build_object('pipelineVersion', 2, 'uploadId', upload_id_value)
  )
  returning id into asset_id_value;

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
      asset_id_value,
      (variant_value->>'kind')::public.media_variant_kind,
      'profile-photos'::public.media_bucket,
      variant_value->>'storagePath',
      lower(variant_value->>'mimeType'),
      (variant_value->>'byteSize')::bigint,
      (variant_value->>'pixelWidth')::integer,
      (variant_value->>'pixelHeight')::integer,
      lower(variant_value->>'contentSha256')
    );
  end loop;

  if is_primary_value then
    update public.profile_photos
    set is_primary = false
    where user_id = owner_user_id
      and is_primary = true
      and deleted_at is null;
  end if;

  insert into public.profile_photos (
    user_id,
    media_asset_id,
    storage_path,
    sort_order,
    is_primary,
    status
  ) values (
    owner_user_id,
    asset_id_value,
    full_path,
    sort_order_value,
    is_primary_value,
    status_value
  )
  returning id into photo_id_value;

  if status_value = 'pending' then
    insert into public.profile_photo_reviews (profile_photo_id, user_id, status)
    values (photo_id_value, owner_user_id, 'pending')
    on conflict (profile_photo_id) do nothing;

    insert into public.content_moderation_queue (
      target_type,
      target_id,
      owner_id,
      status,
      priority,
      reason,
      metadata
    ) values (
      'profile_photo',
      photo_id_value,
      owner_user_id,
      'pending',
      'normal',
      'New profile photo',
      jsonb_build_object('mediaAssetId', asset_id_value, 'pipelineVersion', 2)
    )
    on conflict (target_type, target_id) do nothing;
  end if;

  insert into public.media_processing_jobs (
    media_asset_id,
    owner_id,
    upload_id,
    status,
    completed_at
  ) values (
    asset_id_value,
    owner_user_id,
    upload_id_value,
    'completed',
    now()
  )
  on conflict (owner_id, upload_id) do update set
    media_asset_id = excluded.media_asset_id,
    status = 'completed',
    completed_at = now(),
    last_error = null,
    updated_at = now();

  return query select photo_id_value, asset_id_value, full_path, status_value;
end;
$$;

create or replace function public.queue_deleted_profile_photo_media()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.deleted_at is null
    and new.deleted_at is not null
    and new.media_asset_id is not null
    and not exists (
      select 1
      from public.media_deletion_queue queue_row
      where queue_row.media_asset_id = new.media_asset_id
        and queue_row.status in ('pending', 'processing', 'failed')
    ) then
    insert into public.media_deletion_queue (
      media_asset_id,
      requested_by,
      reason,
      status,
      not_before
    ) values (
      new.media_asset_id,
      auth.uid(),
      'profile_photo_replaced',
      'pending',
      now() + interval '14 days'
    );
  end if;
  return new;
end;
$$;

drop trigger if exists profile_photos_queue_media_deletion on public.profile_photos;
create trigger profile_photos_queue_media_deletion
after update of deleted_at on public.profile_photos
for each row execute function public.queue_deleted_profile_photo_media();

revoke all on function public.finalize_profile_photo_variant_upload(uuid, integer, boolean, jsonb) from public;
grant execute on function public.finalize_profile_photo_variant_upload(uuid, integer, boolean, jsonb) to authenticated;

revoke all on function public.queue_deleted_profile_photo_media() from public;

notify pgrst, 'reload schema';

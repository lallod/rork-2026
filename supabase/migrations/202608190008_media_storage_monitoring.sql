-- Read-only storage monitoring and conservative untracked-object snapshots.
-- An untracked object is only a review candidate. This migration never deletes files.

update public.feature_flags
set
  metadata = metadata || jsonb_build_object(
    'storage_limit_bytes', 1073741824,
    'storage_warning_percentage', 75,
    'storage_critical_percentage', 90,
    'snapshot_minimum_age_hours', 24
  ),
  updated_at = now()
where key = 'media_cleanup_enabled';

create or replace function public.admin_capture_media_storage_snapshot()
returns jsonb
language plpgsql
security definer
set search_path = public, storage
as $$
declare
  result_value jsonb;
begin
  if not public.is_admin() then
    raise exception 'Admin access required.';
  end if;

  with known_references as materialized (
    select asset.bucket::text as bucket, asset.storage_path as storage_path
    from public.media_assets asset
    where nullif(trim(asset.storage_path), '') is not null
    union
    select variant.bucket::text, variant.storage_path
    from public.media_variants variant
    where nullif(trim(variant.storage_path), '') is not null
    union
    select 'profile-photos', photo.storage_path
    from public.profile_photos photo
    where nullif(trim(photo.storage_path), '') is not null
    union
    select 'post-media', post_asset.storage_path
    from public.post_media post_asset
    where nullif(trim(post_asset.storage_path), '') is not null
    union
    select 'message-media', attachment.storage_path
    from public.message_attachments attachment
    where nullif(trim(attachment.storage_path), '') is not null
    union
    select pool.bucket::text, pool.storage_path
    from public.synthetic_photo_pool pool
    where nullif(trim(pool.storage_path), '') is not null
  ), object_rows as materialized (
    select
      object_row.bucket_id,
      object_row.name,
      object_row.created_at,
      case
        when coalesce(object_row.metadata->>'size', '') ~ '^[0-9]+$'
          then (object_row.metadata->>'size')::bigint
        else 0
      end as byte_size,
      reference.storage_path is not null as is_tracked
    from storage.objects object_row
    left join known_references reference
      on reference.bucket = object_row.bucket_id
     and reference.storage_path = object_row.name
  ), bucket_rows as (
    select
      object_row.bucket_id as bucket,
      count(*)::bigint as object_count,
      coalesce(sum(object_row.byte_size), 0)::bigint as byte_size,
      count(*) filter (
        where not object_row.is_tracked
          and object_row.created_at <= now() - interval '24 hours'
      )::bigint as orphan_count,
      coalesce(sum(object_row.byte_size) filter (
        where not object_row.is_tracked
          and object_row.created_at <= now() - interval '24 hours'
      ), 0)::bigint as orphan_byte_size
    from object_rows object_row
    group by object_row.bucket_id
  ), snapshot_rows as (
    select * from bucket_rows
    union all
    select
      '__total__',
      coalesce(sum(bucket_rows.object_count), 0)::bigint,
      coalesce(sum(bucket_rows.byte_size), 0)::bigint,
      coalesce(sum(bucket_rows.orphan_count), 0)::bigint,
      coalesce(sum(bucket_rows.orphan_byte_size), 0)::bigint
    from bucket_rows
  ), inserted as (
    insert into public.media_storage_snapshots (
      bucket,
      object_count,
      byte_size,
      orphan_count,
      orphan_byte_size,
      source
    )
    select
      snapshot.bucket,
      snapshot.object_count,
      snapshot.byte_size,
      snapshot.orphan_count,
      snapshot.orphan_byte_size,
      'admin_rpc'
    from snapshot_rows snapshot
    returning bucket, object_count, byte_size, orphan_count, orphan_byte_size, captured_at
  )
  select jsonb_build_object(
    'capturedAt', max(inserted.captured_at),
    'buckets', coalesce(jsonb_object_agg(
      inserted.bucket,
      jsonb_build_object(
        'objectCount', inserted.object_count,
        'bytes', inserted.byte_size,
        'untrackedCandidateCount', inserted.orphan_count,
        'untrackedCandidateBytes', inserted.orphan_byte_size
      )
    ), '{}'::jsonb)
  )
  into result_value
  from inserted;

  return result_value;
end;
$$;

create or replace function public.admin_media_storage_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, storage
as $$
declare
  total_object_count bigint := 0;
  total_bytes bigint := 0;
  profile_object_count bigint := 0;
  profile_bytes bigint := 0;
  hard_limit_bytes bigint := 1073741824;
  warning_percentage integer := 75;
  critical_percentage integer := 90;
  usage_percentage numeric := 0;
  state_value text := 'normal';
  latest_snapshot jsonb := 'null'::jsonb;
  previous_snapshot jsonb := 'null'::jsonb;
begin
  if not public.is_admin() then
    raise exception 'Admin access required.';
  end if;

  select
    coalesce((flag.metadata->>'storage_limit_bytes')::bigint, hard_limit_bytes),
    coalesce((flag.metadata->>'storage_warning_percentage')::integer, warning_percentage),
    coalesce((flag.metadata->>'storage_critical_percentage')::integer, critical_percentage)
  into hard_limit_bytes, warning_percentage, critical_percentage
  from public.feature_flags flag
  where flag.key = 'media_cleanup_enabled';

  select
    count(*)::bigint,
    coalesce(sum(
      case
        when coalesce(object_row.metadata->>'size', '') ~ '^[0-9]+$'
          then (object_row.metadata->>'size')::bigint
        else 0
      end
    ), 0)::bigint,
    count(*) filter (where object_row.bucket_id = 'profile-photos')::bigint,
    coalesce(sum(
      case
        when object_row.bucket_id = 'profile-photos'
          and coalesce(object_row.metadata->>'size', '') ~ '^[0-9]+$'
          then (object_row.metadata->>'size')::bigint
        else 0
      end
    ), 0)::bigint
  into total_object_count, total_bytes, profile_object_count, profile_bytes
  from storage.objects object_row;

  usage_percentage := case
    when hard_limit_bytes > 0 then round((total_bytes::numeric * 100) / hard_limit_bytes, 2)
    else 0
  end;

  state_value := case
    when total_bytes >= hard_limit_bytes then 'over_limit'
    when usage_percentage >= critical_percentage then 'critical'
    when usage_percentage >= warning_percentage then 'warning'
    else 'normal'
  end;

  select to_jsonb(snapshot_row)
  into latest_snapshot
  from public.media_storage_snapshots snapshot_row
  where snapshot_row.bucket = '__total__'
  order by snapshot_row.captured_at desc
  limit 1;

  select to_jsonb(snapshot_row)
  into previous_snapshot
  from public.media_storage_snapshots snapshot_row
  where snapshot_row.bucket = '__total__'
  order by snapshot_row.captured_at desc
  offset 1
  limit 1;

  return jsonb_build_object(
    'generatedAt', now(),
    'state', state_value,
    'total', jsonb_build_object('objectCount', total_object_count, 'bytes', total_bytes),
    'profilePhotos', jsonb_build_object('objectCount', profile_object_count, 'bytes', profile_bytes),
    'other', jsonb_build_object(
      'objectCount', greatest(total_object_count - profile_object_count, 0),
      'bytes', greatest(total_bytes - profile_bytes, 0)
    ),
    'budget', jsonb_build_object(
      'hardLimitBytes', hard_limit_bytes,
      'warningPercentage', warning_percentage,
      'criticalPercentage', critical_percentage,
      'usagePercentage', usage_percentage
    ),
    'latestSnapshot', coalesce(latest_snapshot, 'null'::jsonb),
    'previousSnapshot', coalesce(previous_snapshot, 'null'::jsonb)
  );
end;
$$;

revoke all on function public.admin_capture_media_storage_snapshot() from public, anon;
revoke all on function public.admin_media_storage_status() from public, anon;
grant execute on function public.admin_capture_media_storage_snapshot() to authenticated;
grant execute on function public.admin_media_storage_status() to authenticated;

notify pgrst, 'reload schema';

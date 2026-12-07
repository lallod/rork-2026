-- Compact, aggregate-only media operations view for active administrators.

create or replace function public.admin_media_pipeline_overview()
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
    'generatedAt', now(),
    'featureFlags', coalesce((
      select jsonb_object_agg(
        flag.key,
        jsonb_build_object(
          'enabled', flag.enabled,
          'productionReady', coalesce((flag.metadata->>'production_ready')::boolean, false),
          'rolloutPercentage', coalesce((flag.metadata->>'rollout_percentage')::integer, 0)
        )
      )
      from public.feature_flags flag
      where flag.key in ('media_pipeline_v2', 'photo_blur_enabled', 'media_moderation_pending', 'media_cleanup_enabled')
    ), '{}'::jsonb),
    'storage', jsonb_build_object(
      'objectCount', (
        select count(*) from storage.objects object_row where object_row.bucket_id = 'profile-photos'
      ),
      'bytes', (
        select coalesce(sum(
          case
            when coalesce(object_row.metadata->>'size', '') ~ '^[0-9]+$'
              then (object_row.metadata->>'size')::bigint
            else 0
          end
        ), 0)
        from storage.objects object_row
        where object_row.bucket_id = 'profile-photos'
      )
    ),
    'assets', jsonb_build_object(
      'active', (
        select count(*) from public.media_assets asset
        where asset.bucket = 'profile-photos'::public.media_bucket and asset.deleted_at is null
      ),
      'pipelineV2', (
        select count(*) from public.media_assets asset
        where asset.bucket = 'profile-photos'::public.media_bucket
          and asset.deleted_at is null
          and asset.metadata->>'pipelineVersion' = '2'
      ),
      'legacy', (
        select count(*) from public.media_assets asset
        where asset.bucket = 'profile-photos'::public.media_bucket
          and asset.deleted_at is null
          and coalesce(asset.metadata->>'pipelineVersion', '') <> '2'
      ),
      'trackedBytes', (
        select coalesce(sum(asset.byte_size), 0) from public.media_assets asset
        where asset.bucket = 'profile-photos'::public.media_bucket and asset.deleted_at is null
      )
    ),
    'variants', jsonb_build_object(
      'active', (select count(*) from public.media_variants variant where variant.deleted_at is null),
      'bytes', (select coalesce(sum(variant.byte_size), 0) from public.media_variants variant where variant.deleted_at is null),
      'completeAssets', (
        select count(*)
        from public.media_assets asset
        where asset.bucket = 'profile-photos'::public.media_bucket
          and asset.deleted_at is null
          and asset.metadata->>'pipelineVersion' = '2'
          and 4 = (
            select count(distinct variant.kind)
            from public.media_variants variant
            where variant.media_asset_id = asset.id and variant.deleted_at is null
          )
      ),
      'incompleteAssets', (
        select count(*)
        from public.media_assets asset
        where asset.bucket = 'profile-photos'::public.media_bucket
          and asset.deleted_at is null
          and asset.metadata->>'pipelineVersion' = '2'
          and 4 <> (
            select count(distinct variant.kind)
            from public.media_variants variant
            where variant.media_asset_id = asset.id and variant.deleted_at is null
          )
      )
    ),
    'moderation', jsonb_build_object(
      'pendingPhotos', (select count(*) from public.profile_photos photo where photo.status = 'pending' and photo.deleted_at is null),
      'decisions', (select count(*) from public.media_moderation_decisions),
      'decisions24h', (select count(*) from public.media_moderation_decisions decision where decision.created_at >= now() - interval '24 hours')
    ),
    'privacy', coalesce((
      select jsonb_object_agg(grouped.visibility_mode, grouped.row_count)
      from (
        select setting.visibility_mode::text as visibility_mode, count(*) as row_count
        from public.profile_photo_privacy_settings setting
        group by setting.visibility_mode
      ) grouped
    ), '{}'::jsonb),
    'accessRequests', coalesce((
      select jsonb_object_agg(grouped.status, grouped.row_count)
      from (
        select request.status::text as status, count(*) as row_count
        from public.photo_access_requests request
        group by request.status
      ) grouped
    ), '{}'::jsonb),
    'processing', jsonb_build_object(
      'pending', (select count(*) from public.media_processing_jobs job where job.status = 'pending'),
      'processing', (select count(*) from public.media_processing_jobs job where job.status = 'processing'),
      'failed', (select count(*) from public.media_processing_jobs job where job.status = 'failed'),
      'completed', (select count(*) from public.media_processing_jobs job where job.status = 'completed')
    ),
    'deletion', jsonb_build_object(
      'pending', (select count(*) from public.media_deletion_queue queue_row where queue_row.status = 'pending'),
      'due', (select count(*) from public.media_deletion_queue queue_row where queue_row.status in ('pending', 'failed') and queue_row.not_before <= now()),
      'processing', (select count(*) from public.media_deletion_queue queue_row where queue_row.status = 'processing'),
      'failed', (select count(*) from public.media_deletion_queue queue_row where queue_row.status = 'failed'),
      'completed', (select count(*) from public.media_deletion_queue queue_row where queue_row.status = 'completed')
    ),
    'latestSnapshot', coalesce((
      select to_jsonb(snapshot)
      from public.media_storage_snapshots snapshot
      where snapshot.bucket = 'profile-photos'
      order by snapshot.captured_at desc
      limit 1
    ), 'null'::jsonb)
  ) into result_value;

  return result_value;
end;
$$;

revoke all on function public.admin_media_pipeline_overview() from public, anon;
grant execute on function public.admin_media_pipeline_overview() to authenticated;

notify pgrst, 'reload schema';

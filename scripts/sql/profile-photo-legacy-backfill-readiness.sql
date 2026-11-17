with photo_rows as (
  select
    photo.id,
    photo.user_id,
    profile.is_synthetic_user,
    profile.status as profile_status,
    photo.status as photo_status,
    photo.storage_path,
    photo.external_url,
    photo.media_asset_id,
    asset.processing_status,
    asset.metadata->>'pipelineVersion' as pipeline_version,
    count(variant.id) filter (where variant.deleted_at is null) as variant_count,
    count(distinct variant.kind) filter (where variant.deleted_at is null) as variant_kind_count
  from public.profile_photos photo
  join public.profiles profile on profile.user_id = photo.user_id
  left join public.media_assets asset on asset.id = photo.media_asset_id
  left join public.media_variants variant on variant.media_asset_id = asset.id
  where photo.deleted_at is null
    and profile.deleted_at is null
  group by photo.id, profile.user_id, profile.is_synthetic_user, profile.status, asset.id
), classified as (
  select
    photo_rows.*,
    case
      when photo_rows.is_synthetic_user then 'synthetic_excluded'
      when photo_rows.external_url is not null then 'external_url_excluded'
      when photo_rows.storage_path is null then 'missing_source_excluded'
      when photo_rows.media_asset_id is null then 'missing_asset_blocked'
      when photo_rows.pipeline_version = '2' and photo_rows.variant_kind_count = 4 then 'already_complete'
      when photo_rows.pipeline_version = '2' then 'v2_incomplete_blocked'
      else 'eligible_real_legacy'
    end as migration_class
  from photo_rows
)
select
  coalesce((
    select jsonb_object_agg(grouped.migration_class, grouped.row_count)
    from (
      select migration_class, count(*)::integer as row_count
      from classified
      group by migration_class
    ) grouped
  ), '{}'::jsonb) as classification,
  coalesce((
    select jsonb_agg(jsonb_build_object(
      'photoId', classified.id,
      'userId', classified.user_id,
      'photoStatus', classified.photo_status,
      'profileStatus', classified.profile_status,
      'sourcePath', classified.storage_path,
      'mediaAssetId', classified.media_asset_id,
      'variantCount', classified.variant_count
    ) order by classified.user_id, classified.id)
    from classified
    where classified.migration_class = 'eligible_real_legacy'
  ), '[]'::jsonb) as eligible_candidates;

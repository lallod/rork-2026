select jsonb_build_object(
  'buckets', (select jsonb_agg(jsonb_build_object('id', id, 'public', public) order by id)
    from storage.buckets where id in ('profile-photos', 'post-media', 'story-media', 'message-media', 'service-media', 'event-media')),
  'flags', (select jsonb_agg(jsonb_build_object('key', key, 'enabled', enabled, 'productionReady', metadata->'production_ready') order by key)
    from public.feature_flags where key in ('media_pipeline_v2', 'photo_blur_enabled', 'media_cleanup_enabled')),
  'photoPrivacy', (select jsonb_agg(to_jsonb(counts)) from (
    select visibility_mode, count(*) as profiles from public.profile_photo_privacy_settings group by visibility_mode
  ) counts),
  'photoRows', (select jsonb_build_object(
    'active', count(*) filter (where deleted_at is null),
    'missingMediaAsset', count(*) filter (where deleted_at is null and media_asset_id is null)
  ) from public.profile_photos),
  'activeVariants', (select jsonb_agg(to_jsonb(counts)) from (
    select kind, count(*) as variants from public.media_variants where deleted_at is null group by kind
  ) counts),
  'profilePhotoObjectCache', (select jsonb_build_object(
    'objects', count(*),
    'oneYearMetadata', count(*) filter (where metadata->>'cacheControl' in ('31536000', 'max-age=31536000')),
    'oneHourMetadata', count(*) filter (where metadata->>'cacheControl' in ('3600', 'max-age=3600')),
    'missingOrOtherMetadata', count(*) filter (where coalesce(metadata->>'cacheControl', '') not in ('31536000', 'max-age=31536000', '3600', 'max-age=3600'))
  ) from storage.objects where bucket_id = 'profile-photos'),
  'grants', (select jsonb_build_object(
    'active', count(*) filter (where revoked_at is null and (expires_at is null or expires_at > now())),
    'revoked', count(*) filter (where revoked_at is not null)
  ) from public.photo_access_grants),
  'rpcPermissions', jsonb_build_object(
    'anonResolver', has_function_privilege('anon', 'public.resolve_profile_photo_media(uuid[],public.media_variant_kind)', 'EXECUTE'),
    'memberResolver', has_function_privilege('authenticated', 'public.resolve_profile_photo_media(uuid[],public.media_variant_kind)', 'EXECUTE'),
    'memberInternalAccessHelper', has_function_privilege('authenticated', 'public.profile_photo_access_level(uuid,uuid)', 'EXECUTE'),
    'memberDirectPrivacyWrite', has_table_privilege('authenticated', 'public.profile_photo_privacy_settings', 'UPDATE')
  ),
  'storageSelectPolicies', (select jsonb_agg(jsonb_build_object('name', policyname, 'roles', roles, 'predicate', qual) order by policyname)
    from pg_policies where schemaname = 'storage' and tablename = 'objects' and cmd in ('SELECT', 'ALL'))
) as inventory;

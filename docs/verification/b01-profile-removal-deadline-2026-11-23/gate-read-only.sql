SELECT clock_timestamp() AS observed_at, key, enabled,
       metadata -> 'production_ready' AS production_ready
FROM public.feature_flags
WHERE key = 'media_cleanup_enabled';

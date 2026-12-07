SELECT clock_timestamp() AS observed_at,
  count(*)::integer AS registered_cron_jobs,
  count(*) FILTER (WHERE to_jsonb(j)->>'active' = 'true')::integer AS active_cron_jobs,
  count(*) FILTER (WHERE to_jsonb(j)->>'command' ILIKE '%process-media-deletions%')::integer AS named_media_jobs,
  count(*) FILTER (WHERE to_jsonb(j)->>'active' = 'true'
    AND to_jsonb(j)->>'command' ILIKE '%process-media-deletions%')::integer AS active_named_media_jobs
FROM cron.job AS j;

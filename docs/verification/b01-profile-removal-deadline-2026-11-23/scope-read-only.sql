SELECT clock_timestamp() AS observed_at,
  public.media_asset_reference_count('d7178ea9-f713-42f3-9619-32a96e100bd8'::uuid) AS active_references,
  (SELECT count(*)::integer FROM public.media_variants
   WHERE media_asset_id = 'd7178ea9-f713-42f3-9619-32a96e100bd8'::uuid
     AND deleted_at IS NULL) AS active_variants,
  to_regclass('cron.job') IS NOT NULL AS cron_job_relation_present;

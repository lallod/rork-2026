SELECT
  clock_timestamp() AS observed_at,
  (SELECT row_to_json(job_row)
   FROM (SELECT id, media_asset_id, reason, status, not_before, completed_at
         FROM public.media_deletion_queue
         WHERE id = 'c3f0564c-6b27-4ec8-9a3a-867d8529ab89'::uuid
           AND media_asset_id = 'd7178ea9-f713-42f3-9619-32a96e100bd8'::uuid) AS job_row) AS deletion_job,
  (SELECT count(*)::integer
   FROM storage.objects
   WHERE bucket_id = 'profile-photos'
     AND name = 'c2741ba3-9008-4a59-8e74-8c493faf8521/1794240864691-1-6ymlmfcm.jpg') AS matching_storage_objects;

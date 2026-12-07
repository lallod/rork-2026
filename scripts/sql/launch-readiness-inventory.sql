select jsonb_build_object(
  'migration_versions', (
    select coalesce(jsonb_agg(version order by version), '[]'::jsonb)
    from supabase_migrations.schema_migrations
  ),
  'profile_triggers', (
    select coalesce(jsonb_agg(jsonb_build_object(
      'name', t.tgname,
      'enabled', t.tgenabled,
      'function', p.proname
    ) order by t.tgname), '[]'::jsonb)
    from pg_trigger t
    join pg_proc p on p.oid = t.tgfoid
    where t.tgrelid = 'public.profiles'::regclass and not t.tgisinternal
  ),
  'scheduled_jobs', (
    select coalesce(jsonb_agg(jsonb_build_object(
      'name', jobname, 'active', active, 'schedule', schedule
    ) order by jobname), '[]'::jsonb)
    from cron.job
  ),
  'latest_job_runs', (
    select coalesce(jsonb_agg(jsonb_build_object(
      'name', j.jobname, 'status', r.status, 'started_at', r.start_time, 'ended_at', r.end_time
    ) order by j.jobname), '[]'::jsonb)
    from cron.job j
    left join lateral (
      select status, start_time, end_time from cron.job_run_details
      where jobid = j.jobid order by start_time desc limit 1
    ) r on true
  ),
  'media_release_flags', (
    select coalesce(jsonb_agg(jsonb_build_object(
      'key', key, 'enabled', enabled,
      'production_ready', metadata ->> 'production_ready'
    ) order by key), '[]'::jsonb)
    from public.feature_flags
    where key in ('media_cleanup_enabled', 'media_pipeline_v2', 'photo_blur_enabled', 'media_moderation_pending')
  ),
  'media_deletion_queue', (
    select jsonb_build_object(
      'pending', count(*) filter (where status = 'pending'),
      'processing', count(*) filter (where status = 'processing'),
      'failed', count(*) filter (where status = 'failed'),
      'due', count(*) filter (where status in ('pending', 'failed') and not_before <= now())
    ) from public.media_deletion_queue
  ),
  'storage_policies', (
    select coalesce(jsonb_agg(jsonb_build_object(
      'table', tablename, 'name', policyname, 'command', cmd, 'roles', roles
    ) order by tablename, policyname), '[]'::jsonb)
    from pg_policies where schemaname = 'storage'
  ),
  'profile_groups', (
    select coalesce(jsonb_agg(to_jsonb(g)), '[]'::jsonb)
    from (
      select role, status, coalesce(is_internal_test_account, false) as internal_test,
        count(*) as profiles
      from public.profiles
      where deleted_at is null
      group by role, status, coalesce(is_internal_test_account, false)
      order by role, status, internal_test
    ) g
  ),
  'statement_performance', (
    select jsonb_build_object(
      'tracked_statements', count(*),
      'statements_mean_over_500ms', count(*) filter (where mean_exec_time > 500),
      'largest_mean_ms', round(max(mean_exec_time)::numeric, 2)
    )
    from pg_stat_statements
    where dbid = (select oid from pg_database where datname = current_database())
      and calls >= 10
  )
) as launch_inventory;

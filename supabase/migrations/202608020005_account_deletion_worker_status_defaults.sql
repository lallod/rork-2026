create or replace function public.admin_account_deletion_worker_status()
returns jsonb
language plpgsql
security definer
set search_path = public, cron, pg_temp
as $$
declare
  heartbeat public.operations_heartbeats%rowtype;
  activation public.account_deletion_worker_activations%rowtype;
  schedule_row record;
begin
  if not public.is_admin() then
    raise exception 'Admin access is required';
  end if;

  select * into heartbeat
  from public.operations_heartbeats
  where operation_key = 'account_deletion_worker';

  select * into activation
  from public.account_deletion_worker_activations
  order by started_at desc
  limit 1;

  select jobid, schedule, active, database, username
  into schedule_row
  from cron.job
  where jobname = 'kurdlove-account-deletion-daily'
  order by jobid desc
  limit 1;

  return jsonb_build_object(
    'generatedAt', now(),
    'deploymentVerified', coalesce(activation.status = 'passed', false),
    'activation', jsonb_build_object(
      'status', activation.status,
      'startedAt', activation.started_at,
      'completedAt', activation.completed_at,
      'checks', coalesce(activation.checks, '{}'::jsonb),
      'errorCode', activation.error_code
    ),
    'schedule', jsonb_build_object(
      'configured', coalesce(schedule_row.jobid is not null, false),
      'active', coalesce(schedule_row.active, false),
      'expression', schedule_row.schedule,
      'database', schedule_row.database
    ),
    'heartbeat', jsonb_build_object(
      'lastStartedAt', heartbeat.last_started_at,
      'lastSucceededAt', heartbeat.last_succeeded_at,
      'lastFailedAt', heartbeat.last_failed_at,
      'lastSummary', coalesce(heartbeat.last_summary, '{}'::jsonb),
      'lastErrorCode', heartbeat.last_error_code
    )
  );
end;
$$;

revoke all on function public.admin_account_deletion_worker_status() from public, anon;
grant execute on function public.admin_account_deletion_worker_status() to authenticated;

create or replace function public.admin_data_governance_overview()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  heartbeat public.operations_heartbeats%rowtype;
  deletion_counts jsonb;
  export_counts jsonb;
  retention_counts jsonb;
  due_count integer;
  stale_count integer;
  failed_count integer;
  heartbeat_stale boolean;
begin
  if not public.is_admin() then
    raise exception 'Admin access is required';
  end if;

  select * into heartbeat from public.operations_heartbeats where operation_key = 'account_deletion_worker';
  heartbeat_stale := heartbeat.operation_key is not null
    and (heartbeat.last_succeeded_at is null or heartbeat.last_succeeded_at < now() - interval '36 hours');

  select
    count(*) filter (where status in ('requested', 'failed') and scheduled_for <= now()),
    count(*) filter (where status = 'processing' and updated_at < now() - interval '30 minutes'),
    count(*) filter (where status = 'failed'),
    jsonb_build_object(
      'requested', count(*) filter (where status = 'requested'),
      'due', count(*) filter (where status in ('requested', 'failed') and scheduled_for <= now()),
      'processing', count(*) filter (where status = 'processing'),
      'staleProcessing', count(*) filter (where status = 'processing' and updated_at < now() - interval '30 minutes'),
      'failed', count(*) filter (where status = 'failed'),
      'legalHold', count(*) filter (where status = 'legal_hold'),
      'completed30Days', count(*) filter (where status = 'completed' and completed_at >= now() - interval '30 days'),
      'oldestDueAt', min(scheduled_for) filter (where status in ('requested', 'failed') and scheduled_for <= now()),
      'lastCompletedAt', max(completed_at) filter (where status = 'completed')
    )
  into due_count, stale_count, failed_count, deletion_counts
  from public.account_deletion_requests;

  select jsonb_build_object(
    'completed24Hours', count(*) filter (where status = 'completed' and completed_at >= now() - interval '24 hours'),
    'failed24Hours', count(*) filter (where status = 'failed' and requested_at >= now() - interval '24 hours'),
    'lastCompletedAt', max(completed_at) filter (where status = 'completed')
  ) into export_counts
  from public.data_export_requests;

  select jsonb_build_object(
    'draft', count(*) filter (where status = 'draft'),
    'active', count(*) filter (where status = 'active'),
    'requiringLegalReview', count(*) filter (where requires_legal_review)
  ) into retention_counts
  from public.data_retention_policies;

  return jsonb_build_object(
    'generatedAt', now(),
    'worker', jsonb_build_object(
      'status', case
        when heartbeat.operation_key is null then 'never_run'
        when stale_count > 0 or due_count > 0 or failed_count > 0 or heartbeat_stale then 'attention'
        when heartbeat.last_failed_at is not null and (heartbeat.last_succeeded_at is null or heartbeat.last_failed_at > heartbeat.last_succeeded_at) then 'failed'
        else 'healthy'
      end,
      'lastStartedAt', heartbeat.last_started_at,
      'lastSucceededAt', heartbeat.last_succeeded_at,
      'lastFailedAt', heartbeat.last_failed_at,
      'lastSummary', coalesce(heartbeat.last_summary, '{}'::jsonb),
      'lastErrorCode', heartbeat.last_error_code,
      'heartbeatStale', coalesce(heartbeat_stale, false)
    ),
    'deletions', deletion_counts,
    'exports', export_counts,
    'retention', retention_counts
  );
end;
$$;

revoke all on function public.admin_data_governance_overview() from public, anon;
grant execute on function public.admin_data_governance_overview() to authenticated;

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
  heartbeat_stale boolean;
  post_activation_run_confirmed boolean;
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

  heartbeat_stale := heartbeat.operation_key is not null
    and (heartbeat.last_succeeded_at is null or heartbeat.last_succeeded_at < now() - interval '36 hours');
  post_activation_run_confirmed := activation.completed_at is not null
    and heartbeat.last_succeeded_at is not null
    and heartbeat.last_succeeded_at > activation.completed_at + interval '1 minute';

  return jsonb_build_object(
    'generatedAt', now(),
    'deploymentVerified', coalesce(activation.status = 'passed', false),
    'postActivationRunConfirmed', coalesce(post_activation_run_confirmed, false),
    'heartbeatStale', coalesce(heartbeat_stale, false),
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

comment on function public.admin_data_governance_overview() is 'Admin-only deletion, export, retention, queue, and 36-hour worker heartbeat health overview.';
comment on function public.admin_account_deletion_worker_status() is 'Admin-only activation, schedule, post-activation run, and stale-heartbeat status without secret values or cron command text.';

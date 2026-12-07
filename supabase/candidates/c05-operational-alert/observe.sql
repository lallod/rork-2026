-- Staging-only aggregate reader for the independently installed alert ledger.
create function public.service_observe_account_deletion()
returns jsonb
language plpgsql stable security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  observed_at timestamptz := statement_timestamp();
  heartbeat jsonb;
  queue_counts jsonb;
  scheduled boolean := false;
begin
  perform public.c05_assert_alert_candidate_target();
  select jsonb_build_object(
    'lastStartedAt', last_started_at,
    'lastSucceededAt', last_succeeded_at,
    'lastFailedAt', last_failed_at
  ) into heartbeat
  from public.operations_heartbeats where operation_key = 'account_deletion_worker';
  select jsonb_build_object(
    'due', count(*) filter(where status in ('requested','failed') and scheduled_for <= observed_at),
    'failed', count(*) filter(where status = 'failed'),
    'staleProcessing', count(*) filter(where status = 'processing' and updated_at < observed_at - interval '30 minutes')
  ) into queue_counts from public.account_deletion_requests;
  if to_regclass('cron.job') is not null then
    execute 'select exists(select 1 from cron.job where jobname = $1 and active)'
      into scheduled using 'kurdlove-account-deletion-daily';
  end if;
  return jsonb_build_object(
    'operation', 'account_deletion_worker', 'observedAt', observed_at,
    'scheduleExpected', scheduled, 'heartbeat', heartbeat, 'queue', queue_counts
  );
end;
$$;
revoke all on function public.service_observe_account_deletion() from public, anon, authenticated, service_role;
grant execute on function public.service_observe_account_deletion() to service_role;

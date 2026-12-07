create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create table if not exists public.account_deletion_worker_activations (
  id uuid primary key default gen_random_uuid(),
  status text not null check (status in ('started', 'passed', 'failed')),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  test_subject_hash text,
  checks jsonb not null default '{}'::jsonb,
  error_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (error_code is null or error_code ~ '^[a-z0-9_:-]{3,120}$')
);

alter table public.account_deletion_worker_activations enable row level security;

drop policy if exists "account_deletion_worker_activations_read_admin" on public.account_deletion_worker_activations;
create policy "account_deletion_worker_activations_read_admin" on public.account_deletion_worker_activations
for select to authenticated
using (public.is_admin());

revoke all on public.account_deletion_worker_activations from anon, authenticated;
grant select on public.account_deletion_worker_activations to authenticated;
grant all on public.account_deletion_worker_activations to service_role;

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
    'deploymentVerified', activation.status = 'passed',
    'activation', jsonb_build_object(
      'status', activation.status,
      'startedAt', activation.started_at,
      'completedAt', activation.completed_at,
      'checks', coalesce(activation.checks, '{}'::jsonb),
      'errorCode', activation.error_code
    ),
    'schedule', jsonb_build_object(
      'configured', schedule_row.jobid is not null,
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

comment on table public.account_deletion_worker_activations is 'Non-secret proof from disposable end-to-end activation tests for the account deletion worker.';
comment on function public.admin_account_deletion_worker_status() is 'Admin-only worker activation, scheduler, and heartbeat status without secret values or cron command text.';

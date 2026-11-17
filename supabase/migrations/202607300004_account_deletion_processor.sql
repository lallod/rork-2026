-- Claim due account-deletion requests safely and preserve an auditable result
-- after auth.users and the linked profile are removed.

create or replace function public.complete_account_deletion_on_profile_removal()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.user_id is not null
    and new.user_id is null
    and new.status in ('requested', 'processing', 'failed')
    and new.legal_hold_reason is null then
    new.status := 'completed';
    new.completed_at := coalesce(new.completed_at, now());
    new.last_error := null;
    new.metadata := coalesce(new.metadata, '{}'::jsonb) || jsonb_build_object(
      'profile_removed_at', now(),
      'identity_anonymized', true
    );
    new.updated_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists complete_account_deletion_on_profile_removal
  on public.account_deletion_requests;
create trigger complete_account_deletion_on_profile_removal
before update of user_id on public.account_deletion_requests
for each row execute function public.complete_account_deletion_on_profile_removal();

create or replace function public.service_claim_account_deletions(requested_limit integer default 20)
returns table (
  request_id uuid,
  target_user_id uuid,
  subject_hash text,
  failure_count integer
)
language sql
security definer
set search_path = public
as $$
  with due as (
    select request.id
    from public.account_deletion_requests request
    where request.user_id is not null
      and request.legal_hold_reason is null
      and request.failure_count < 5
      and (
        (request.status in ('requested', 'failed') and request.scheduled_for <= now())
        or (request.status = 'processing' and request.updated_at <= now() - interval '15 minutes')
      )
    order by request.scheduled_for asc, request.created_at asc
    limit least(greatest(coalesce(requested_limit, 20), 1), 50)
    for update skip locked
  )
  update public.account_deletion_requests request
  set status = 'processing',
      last_error = null,
      updated_at = now(),
      metadata = request.metadata || jsonb_build_object('processing_started_at', now())
  from due
  where request.id = due.id
  returning request.id, request.user_id, request.subject_hash, request.failure_count;
$$;

create or replace function public.service_complete_account_deletion(
  target_request_id uuid,
  result_metadata jsonb default '{}'::jsonb
)
returns void
language sql
security definer
set search_path = public
as $$
  update public.account_deletion_requests
  set status = 'completed',
      completed_at = coalesce(completed_at, now()),
      last_error = null,
      metadata = metadata || coalesce(result_metadata, '{}'::jsonb),
      updated_at = now()
  where id = target_request_id
    and legal_hold_reason is null;
$$;

create or replace function public.service_fail_account_deletion(
  target_request_id uuid,
  failure_message text,
  retry_at timestamptz default (now() + interval '15 minutes')
)
returns void
language sql
security definer
set search_path = public
as $$
  update public.account_deletion_requests
  set status = 'failed',
      failure_count = failure_count + 1,
      last_error = left(coalesce(nullif(trim(failure_message), ''), 'Account deletion worker failed'), 1000),
      scheduled_for = greatest(coalesce(retry_at, now() + interval '15 minutes'), now()),
      updated_at = now()
  where id = target_request_id
    and status = 'processing'
    and legal_hold_reason is null;
$$;

revoke all on function public.service_claim_account_deletions(integer) from public, anon, authenticated;
revoke all on function public.service_complete_account_deletion(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.service_fail_account_deletion(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.service_claim_account_deletions(integer) to service_role;
grant execute on function public.service_complete_account_deletion(uuid, jsonb) to service_role;
grant execute on function public.service_fail_account_deletion(uuid, text, timestamptz) to service_role;

-- Account deletion is immediate for access and public visibility, while a
-- durable queue tracks the later deletion/anonymization obligation.

create extension if not exists pgcrypto;

create table if not exists public.account_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references public.profiles(user_id) on delete set null,
  subject_hash text not null,
  status text not null default 'requested' check (status in ('requested', 'processing', 'completed', 'failed', 'legal_hold', 'cancelled')),
  requested_at timestamptz not null default now(),
  scheduled_for timestamptz not null default (now() + interval '30 days'),
  completed_at timestamptz,
  legal_hold_reason text,
  failure_count integer not null default 0 check (failure_count >= 0),
  last_error text,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists account_deletion_requests_status_schedule_idx
  on public.account_deletion_requests(status, scheduled_for);

alter table public.account_deletion_requests enable row level security;

drop policy if exists "account_deletion_requests_read_own_or_admin" on public.account_deletion_requests;
create policy "account_deletion_requests_read_own_or_admin" on public.account_deletion_requests
for select using (user_id = (select auth.uid()) or public.is_admin());

revoke insert, update, delete on table public.account_deletion_requests from anon, authenticated;
grant select on table public.account_deletion_requests to authenticated;
grant all on table public.account_deletion_requests to service_role;

create or replace function public.service_begin_account_deletion(target_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  target_profile public.profiles%rowtype;
  deletion_request public.account_deletion_requests%rowtype;
  deletion_time timestamptz := now();
begin
  select * into target_profile
  from public.profiles
  where user_id = target_user_id
  for update;

  if target_profile.user_id is null then
    raise exception 'Profile not found.' using errcode = 'P0002';
  end if;
  if coalesce(target_profile.is_synthetic_user, false) then
    raise exception 'Synthetic profiles cannot use account deletion.' using errcode = '22023';
  end if;

  insert into public.account_deletion_requests(
    user_id, subject_hash, status, requested_at, scheduled_for,
    completed_at, legal_hold_reason, last_error, metadata
  ) values (
    target_user_id,
    encode(digest(target_user_id::text, 'sha256'), 'hex'),
    'requested',
    deletion_time,
    deletion_time + interval '30 days',
    null,
    null,
    null,
    jsonb_build_object('source', 'self_service', 'visibility_closed_at', deletion_time)
  )
  on conflict (user_id) do update
  set status = case when account_deletion_requests.status = 'completed' then account_deletion_requests.status else 'requested' end,
      requested_at = least(account_deletion_requests.requested_at, excluded.requested_at),
      scheduled_for = least(account_deletion_requests.scheduled_for, excluded.scheduled_for),
      last_error = null,
      metadata = account_deletion_requests.metadata || excluded.metadata,
      updated_at = deletion_time
  returning * into deletion_request;

  update public.profiles
  set status = 'deleted',
      deleted_at = coalesce(deleted_at, deletion_time),
      profile_visibility = 'none'
  where user_id = target_user_id;

  update public.push_devices
  set disabled_at = coalesce(disabled_at, deletion_time)
  where user_id = target_user_id
    and disabled_at is null;

  return jsonb_build_object(
    'deleted', true,
    'requestId', deletion_request.id,
    'status', deletion_request.status,
    'requestedAt', deletion_request.requested_at,
    'scheduledFor', deletion_request.scheduled_for
  );
end;
$$;

revoke all on function public.service_begin_account_deletion(uuid) from public, anon, authenticated;
grant execute on function public.service_begin_account_deletion(uuid) to service_role;

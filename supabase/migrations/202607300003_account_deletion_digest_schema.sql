-- Supabase installs pgcrypto in the extensions schema. Qualify digest so the
-- security-definer deletion RPC works with its intentionally narrow search path.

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
    encode(extensions.digest(target_user_id::text, 'sha256'), 'hex'),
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

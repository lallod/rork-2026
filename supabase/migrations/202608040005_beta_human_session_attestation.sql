-- Require auditable admin attestation before a beta account counts as a human launch session.

create or replace function public.admin_record_beta_test_session(
  target_invite_id uuid,
  session_status text,
  device_label text,
  build_label text,
  evidence_note text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  actor_id uuid := auth.uid();
  invite_row public.beta_invites%rowtype;
  normalized_status text := lower(btrim(coalesce(session_status, '')));
  normalized_device text := btrim(coalesce(device_label, ''));
  normalized_build text := btrim(coalesce(build_label, ''));
  normalized_evidence text := btrim(coalesce(evidence_note, ''));
  verified_at timestamptz;
begin
  if actor_id is null or not public.is_admin() then
    raise exception 'Admin access required' using errcode = '42501';
  end if;

  if normalized_status not in ('not_started', 'in_progress', 'passed', 'failed') then
    raise exception 'Unsupported beta session status' using errcode = '22023';
  end if;

  select * into invite_row
  from public.beta_invites
  where id = target_invite_id
  for update;

  if not found then
    raise exception 'Beta invite not found' using errcode = 'P0002';
  end if;

  if normalized_status = 'passed' then
    if invite_row.status <> 'accepted' or invite_row.accepted_by is null then
      raise exception 'The beta invite must be accepted before verification' using errcode = '22023';
    end if;
    if length(normalized_device) < 2 or length(normalized_build) < 2 then
      raise exception 'Device and app build are required for a passed session' using errcode = '22023';
    end if;
    if length(normalized_evidence) < 20 then
      raise exception 'Passed session evidence must contain at least 20 characters' using errcode = '22023';
    end if;
    if not exists (
      select 1
      from public.profiles p
      where p.user_id = invite_row.accepted_by
        and p.role = 'member'
        and p.status = 'active'
        and p.deleted_at is null
        and coalesce(p.is_synthetic_user, false) = false
        and p.profile_completed_at is not null
        and coalesce(p.completion_score, 0) >= 70
        and public.has_current_legal_consents(p.user_id)
        and exists (
          select 1
          from public.profile_photos pp
          where pp.user_id = p.user_id
            and pp.status = 'approved'
            and pp.deleted_at is null
        )
    ) then
      raise exception 'Tester must be launch-ready with current consent and an approved photo' using errcode = '22023';
    end if;
    verified_at := now();
  end if;

  update public.beta_invites
  set metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
    'human_session_status', normalized_status,
    'human_session_device', normalized_device,
    'human_session_build', normalized_build,
    'human_session_evidence', normalized_evidence,
    'human_session_verified_at', case when normalized_status = 'passed' then verified_at::text else '' end,
    'human_session_verified_by', case when normalized_status = 'passed' then actor_id::text else '' end
  )
  where id = invite_row.id;

  insert into public.admin_actions (admin_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'beta_test_session_recorded',
    'beta_invite',
    invite_row.id,
    jsonb_build_object(
      'session_status', normalized_status,
      'has_device', length(normalized_device) > 0,
      'has_build', length(normalized_build) > 0,
      'has_evidence', length(normalized_evidence) > 0,
      'verified_at', verified_at
    )
  );

  return jsonb_build_object(
    'invite_id', invite_row.id,
    'status', normalized_status,
    'verified_at', verified_at
  );
end;
$$;

revoke all on function public.admin_record_beta_test_session(uuid, text, text, text, text) from public, anon;
grant execute on function public.admin_record_beta_test_session(uuid, text, text, text, text) to authenticated, service_role;

comment on function public.admin_record_beta_test_session(uuid, text, text, text, text)
is 'Records audited human beta-session evidence. Passed status requires a launch-ready consenting real member and approved photo.';

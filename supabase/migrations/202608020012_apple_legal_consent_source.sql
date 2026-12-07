-- Record Apple registration consent distinctly from email and Google registration.

alter table public.user_legal_consents
  drop constraint if exists user_legal_consents_source_check;

alter table public.user_legal_consents
  add constraint user_legal_consents_source_check
  check (source in ('email_registration', 'google_registration', 'apple_registration', 'reconsent'));

create or replace function public.accept_current_legal_policies(
  accepted_policy_versions jsonb,
  acceptance_locale text default 'en',
  acceptance_source text default 'reconsent',
  client_platform text default null,
  client_app_version text default null
)
returns table (accepted_count integer, consented_at timestamptz)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  current_user_id uuid := auth.uid();
  accepted_time timestamptz := now();
  policy_record public.legal_policy_versions%rowtype;
  inserted_count integer := 0;
begin
  if current_user_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if acceptance_locale <> 'en' then
    raise exception 'Unsupported legal policy locale.' using errcode = '22023';
  end if;
  if acceptance_source not in ('email_registration', 'google_registration', 'apple_registration', 'reconsent') then
    raise exception 'Invalid consent source.' using errcode = '22023';
  end if;
  if jsonb_typeof(accepted_policy_versions) <> 'object' then
    raise exception 'Policy versions must be an object.' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.profiles profile
    where profile.user_id = current_user_id
      and profile.deleted_at is null
      and profile.is_synthetic_user is not true
      and profile.status not in ('hidden', 'suspended', 'deleted')
  ) then
    raise exception 'An available real profile is required.' using errcode = '42501';
  end if;

  for policy_record in
    select * from public.legal_policy_versions policy
    where policy.status = 'current' and policy.required and policy.locale = acceptance_locale
    order by policy.policy_type
  loop
    if accepted_policy_versions ->> policy_record.policy_type is distinct from policy_record.version then
      raise exception 'Current % policy version was not accepted.', policy_record.policy_type using errcode = '22023';
    end if;

    insert into public.user_legal_consents (
      user_id, subject_hash, policy_id, policy_type, policy_version, policy_title,
      policy_checksum, accepted_at, locale, source, client_platform,
      client_app_version, evidence
    ) values (
      current_user_id,
      encode(extensions.digest(current_user_id::text, 'sha256'), 'hex'),
      policy_record.id,
      policy_record.policy_type,
      policy_record.version,
      policy_record.title,
      policy_record.checksum,
      accepted_time,
      acceptance_locale,
      acceptance_source,
      nullif(left(trim(coalesce(client_platform, '')), 80), ''),
      nullif(left(trim(coalesce(client_app_version, '')), 80), ''),
      jsonb_build_object('server_recorded', true)
    )
    on conflict (user_id, policy_id) do update set
      accepted_at = excluded.accepted_at,
      source = excluded.source,
      client_platform = excluded.client_platform,
      client_app_version = excluded.client_app_version,
      evidence = public.user_legal_consents.evidence || excluded.evidence,
      revoked_at = null;
    inserted_count := inserted_count + 1;
  end loop;

  return query select inserted_count, accepted_time;
end;
$$;

revoke all on function public.accept_current_legal_policies(jsonb, text, text, text, text) from public, anon;
grant execute on function public.accept_current_legal_policies(jsonb, text, text, text, text) to authenticated, service_role;

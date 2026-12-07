-- Versioned legal-policy acceptance with server timestamps and re-consent gates.

create table if not exists public.legal_policy_versions (
  id uuid primary key default gen_random_uuid(),
  policy_type text not null check (policy_type in ('terms', 'privacy', 'community_guidelines', 'safety', 'sensitive_data')),
  version text not null,
  locale text not null default 'en',
  title text not null,
  summary text not null,
  content_path text not null,
  checksum text not null,
  status text not null default 'draft' check (status in ('draft', 'current', 'retired')),
  required boolean not null default true,
  effective_at timestamptz not null,
  published_at timestamptz,
  created_by uuid references public.profiles(user_id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (policy_type, version, locale)
);

create unique index if not exists legal_policy_versions_one_current_idx
on public.legal_policy_versions(policy_type, locale)
where status = 'current';

create table if not exists public.user_legal_consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(user_id) on delete set null,
  subject_hash text not null,
  policy_id uuid not null references public.legal_policy_versions(id),
  policy_type text not null,
  policy_version text not null,
  policy_title text not null,
  policy_checksum text not null,
  accepted_at timestamptz not null default now(),
  locale text not null default 'en',
  source text not null check (source in ('email_registration', 'google_registration', 'reconsent')),
  client_platform text,
  client_app_version text,
  evidence jsonb not null default '{}'::jsonb,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, policy_id)
);

create index if not exists user_legal_consents_user_accepted_idx
on public.user_legal_consents(user_id, accepted_at desc)
where revoked_at is null;

create index if not exists user_legal_consents_subject_idx
on public.user_legal_consents(subject_hash, accepted_at desc);

alter table public.legal_policy_versions enable row level security;
alter table public.user_legal_consents enable row level security;

drop policy if exists "legal_policy_versions_read" on public.legal_policy_versions;
create policy "legal_policy_versions_read" on public.legal_policy_versions
for select using (status = 'current' or public.is_admin());

drop policy if exists "legal_policy_versions_admin_write" on public.legal_policy_versions;
create policy "legal_policy_versions_admin_write" on public.legal_policy_versions
for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "user_legal_consents_read" on public.user_legal_consents;
create policy "user_legal_consents_read" on public.user_legal_consents
for select using (user_id = (select auth.uid()) or public.is_admin());

grant select on table public.legal_policy_versions to anon, authenticated;
grant select on table public.user_legal_consents to authenticated;
revoke insert, update, delete on table public.user_legal_consents from anon, authenticated;

insert into public.legal_policy_versions (
  policy_type, version, locale, title, summary, content_path, checksum,
  status, required, effective_at, published_at
)
values
  ('terms', '2026-08-02', 'en', 'Terms of Service', 'Use accurate information, act lawfully, respect other members, and follow moderation decisions.', '/settings-detail?section=terms', encode(extensions.digest('terms|2026-08-02|accurate-lawful-respect-moderation', 'sha256'), 'hex'), 'current', true, '2026-08-02T00:00:00Z', now()),
  ('privacy', '2026-08-02', 'en', 'Privacy Policy', 'Explains how account, profile, location preference, messaging, service, event, payment, and safety data are used.', '/settings-detail?section=privacy', encode(extensions.digest('privacy|2026-08-02|account-profile-location-messaging-safety', 'sha256'), 'hex'), 'current', true, '2026-08-02T00:00:00Z', now()),
  ('community_guidelines', '2026-08-02', 'en', 'Community Guidelines', 'No harassment, hate, threats, scams, spam, impersonation, or unsafe services and events.', '/settings-detail?section=guidelines', encode(extensions.digest('community|2026-08-02|respect-no-harassment-scams-spam', 'sha256'), 'hex'), 'current', true, '2026-08-02T00:00:00Z', now()),
  ('safety', '2026-08-02', 'en', 'Safety Policy', 'Use reporting, blocking, verification, privacy controls, and safe offline meeting practices.', '/safety', encode(extensions.digest('safety|2026-08-02|report-block-verify-safe-meetings', 'sha256'), 'hex'), 'current', true, '2026-08-02T00:00:00Z', now()),
  ('sensitive_data', '2026-08-02', 'en', 'Sensitive Profile Data Consent', 'Explicit consent to process Kurdish identity, religion, dating preferences, and related profile data for matching and community features.', '/settings-detail?section=privacy', encode(extensions.digest('sensitive|2026-08-02|identity-religion-dating-matching', 'sha256'), 'hex'), 'current', true, '2026-08-02T00:00:00Z', now())
on conflict (policy_type, version, locale) do update set
  title = excluded.title,
  summary = excluded.summary,
  content_path = excluded.content_path,
  checksum = excluded.checksum,
  status = excluded.status,
  required = excluded.required,
  effective_at = excluded.effective_at,
  published_at = coalesce(public.legal_policy_versions.published_at, excluded.published_at),
  updated_at = now();

create or replace function public.has_current_legal_consents(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, extensions
as $$
  select target_user_id is not null
    and not exists (
      select 1
      from public.legal_policy_versions policy
      where policy.status = 'current'
        and policy.required
        and policy.locale = 'en'
        and not exists (
          select 1
          from public.user_legal_consents consent
          where consent.user_id = target_user_id
            and consent.policy_id = policy.id
            and consent.revoked_at is null
        )
    );
$$;

create or replace function public.my_legal_consent_status()
returns table (
  requires_consent boolean,
  missing_policy_types text[],
  current_versions jsonb,
  accepted_versions jsonb
)
language sql
stable
security definer
set search_path = public
as $$
  with current_policies as (
    select policy.id, policy.policy_type, policy.version
    from public.legal_policy_versions policy
    where policy.status = 'current' and policy.required and policy.locale = 'en'
  ), accepted as (
    select consent.policy_id, consent.policy_type, consent.policy_version
    from public.user_legal_consents consent
    where consent.user_id = auth.uid() and consent.revoked_at is null
  )
  select
    exists (select 1 from current_policies policy where not exists (select 1 from accepted consent where consent.policy_id = policy.id)),
    coalesce(array_agg(policy.policy_type order by policy.policy_type) filter (where consent.policy_id is null), '{}'),
    coalesce(jsonb_object_agg(policy.policy_type, policy.version), '{}'::jsonb),
    coalesce((select jsonb_object_agg(a.policy_type, a.policy_version) from accepted a), '{}'::jsonb)
  from current_policies policy
  left join accepted consent on consent.policy_id = policy.id;
$$;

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
  if acceptance_source not in ('email_registration', 'google_registration', 'reconsent') then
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

revoke all on function public.has_current_legal_consents(uuid) from public, anon;
revoke all on function public.my_legal_consent_status() from public, anon;
revoke all on function public.accept_current_legal_policies(jsonb, text, text, text, text) from public, anon;
grant execute on function public.has_current_legal_consents(uuid) to authenticated, service_role;
grant execute on function public.my_legal_consent_status() to authenticated, service_role;
grant execute on function public.accept_current_legal_policies(jsonb, text, text, text, text) to authenticated, service_role;

create or replace function public.is_public_dating_profile(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles profile
    where profile.user_id = target_user_id
      and public.is_real_active_profile(profile.user_id)
      and public.has_current_legal_consents(profile.user_id)
      and profile.profile_visibility = 'everyone'
      and char_length(trim(coalesce(profile.display_name, ''))) >= 2
      and profile.birthday is not null
      and profile.birthday <= (current_date - interval '18 years')
      and char_length(trim(coalesce(profile.gender, ''))) >= 1
      and char_length(trim(coalesce(profile.bio, ''))) >= 12
      and char_length(trim(coalesce(profile.about, ''))) >= 24
      and coalesce(array_length(profile.interests, 1), 0) >= 3
      and public.has_resolved_public_location(profile.user_id)
      and public.has_approved_primary_profile_photo(profile.user_id)
  );
$$;

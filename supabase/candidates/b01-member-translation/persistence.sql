-- Inactive B01 candidate. No migration, credentials, provider calls or activation.
begin;

create schema translation_private;
revoke all on schema translation_private from public, anon, authenticated, service_role;

create table translation_private.policy (
  singleton boolean primary key default true check (singleton),
  version text not null default 'unconfigured' check (version ~ '^[A-Za-z0-9._:-]{1,128}$'),
  provider text not null default 'cloudflare-workers-ai' check (provider = 'cloudflare-workers-ai'),
  model text not null default '@cf/google/gemma-4-26b-a4b-it' check (model = '@cf/google/gemma-4-26b-a4b-it'),
  enabled boolean not null default false,
  member_processing_approved boolean not null default false,
  language_quality_approved boolean not null default false,
  member_daily_limit integer not null default 0 check (member_daily_limit between 0 and 10000),
  app_daily_limit integer not null default 0 check (app_daily_limit between 0 and 1000000),
  check (not enabled or (version <> 'unconfigured' and member_processing_approved
    and language_quality_approved and member_daily_limit > 0 and app_daily_limit > 0))
);
insert into translation_private.policy(singleton) values (true);

create table translation_private.consent_events (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles(user_id) on delete cascade,
  policy_version text not null check (policy_version ~ '^[A-Za-z0-9._:-]{1,128}$'),
  granted boolean not null,
  decided_at timestamptz not null default clock_timestamp(),
  unique (id, member_id, policy_version)
);
create table translation_private.consents (
  member_id uuid not null references public.profiles(user_id) on delete cascade,
  policy_version text not null,
  id uuid not null,
  granted boolean not null,
  decided_at timestamptz not null,
  revoked_at timestamptz,
  primary key (member_id, policy_version),
  foreign key (id, member_id, policy_version)
    references translation_private.consent_events(id, member_id, policy_version),
  check ((granted and revoked_at is null) or (not granted and revoked_at is not null))
);
create index translation_consent_grant_rate on translation_private.consent_events(member_id, decided_at)
  where granted;

-- These are application attempt budgets, not Cloudflare's neuron usage or payment balances.
create table translation_private.app_daily_usage (
  usage_day date primary key,
  attempts integer not null default 0 check (attempts between 0 and 1000000)
);
create table translation_private.member_daily_usage (
  usage_day date not null,
  member_id uuid not null references public.profiles(user_id) on delete cascade,
  attempts integer not null default 0 check (attempts between 0 and 10000),
  primary key (usage_day, member_id)
);

alter table translation_private.policy enable row level security;
alter table translation_private.consent_events enable row level security;
alter table translation_private.consents enable row level security;
alter table translation_private.app_daily_usage enable row level security;
alter table translation_private.member_daily_usage enable row level security;

create function translation_private.require_member_identity() returns uuid
language plpgsql set search_path = pg_catalog as $$
declare actor uuid := auth.uid();
begin
  if actor is null or (auth.jwt()->>'role') is distinct from 'authenticated' then
    raise exception using errcode = 'PT401', message = 'UNAUTHORIZED';
  end if;
  return actor;
end;
$$;

create function translation_private.member_eligible(actor uuid) returns boolean
language plpgsql set search_path = pg_catalog as $$
begin
  perform 1 from public.profiles p where p.user_id = actor
    and p.status::text = 'active' and p.deleted_at is null and p.suspended_at is null
    and p.is_synthetic_user is not true and p.birthday is not null
    and p.birthday <= ((clock_timestamp() at time zone 'UTC')::date - interval '18 years')
    for share;
  if not found then return false; end if;
  return public.has_current_legal_consents(actor) is true;
end;
$$;

create function translation_private.policy_json(p translation_private.policy) returns jsonb
language sql immutable set search_path = pg_catalog as $$
  select jsonb_build_object('version', p.version, 'provider', p.provider, 'model', p.model,
    'enabled', p.enabled, 'memberProcessingApproved', p.member_processing_approved,
    'languageQualityApproved', p.language_quality_approved);
$$;

create function translation_private.consent_json(c translation_private.consents) returns jsonb
language sql immutable set search_path = pg_catalog as $$
  select case when c.id is null then null else jsonb_build_object(
    'id', c.id, 'memberId', c.member_id, 'policyVersion', c.policy_version,
    'provider', 'cloudflare-workers-ai', 'granted', c.granted,
    'decidedAt', to_char(c.decided_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'revokedAt', to_char(c.revoked_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) end;
$$;

-- Definer rights allow only the narrow own-account operations below, not table access.
create function public.member_translation_status() returns jsonb
language plpgsql security definer set search_path = pg_catalog
set statement_timeout = '10s' set lock_timeout = '3s' as $$
declare
  actor uuid := translation_private.require_member_identity();
  p translation_private.policy%rowtype;
  c translation_private.consents%rowtype;
  eligible boolean;
begin
  select * into p from translation_private.policy where singleton for share;
  if not found then return jsonb_build_object('policy', null, 'member', null, 'consent', null); end if;
  eligible := translation_private.member_eligible(actor);
  select * into c from translation_private.consents where member_id = actor and policy_version = p.version;
  return jsonb_build_object('policy', translation_private.policy_json(p),
    'member', case when eligible then jsonb_build_object('id', actor, 'status', 'active', 'adultVerified', true) else null end,
    'consent', translation_private.consent_json(c));
end;
$$;

create function public.set_member_translation_consent(policy_version_value text, granted_value boolean)
returns jsonb language plpgsql security definer set search_path = pg_catalog
set statement_timeout = '10s' set lock_timeout = '3s' as $$
declare
  actor uuid := translation_private.require_member_identity();
  p translation_private.policy%rowtype;
  previous translation_private.consents%rowtype;
  receipt translation_private.consent_events%rowtype;
  saved translation_private.consents%rowtype;
begin
  if policy_version_value is null or policy_version_value !~ '^[A-Za-z0-9._:-]{1,128}$'
    or granted_value is null then
    raise exception using errcode = 'PT400', message = 'INVALID_REQUEST';
  end if;
  select * into p from translation_private.policy where singleton for share;
  if granted_value and (not found or not p.enabled or not p.member_processing_approved
    or not p.language_quality_approved or p.version is distinct from policy_version_value) then
    raise exception using errcode = 'PT409', message = 'CONSENT_UNAVAILABLE';
  end if;
  if granted_value and not translation_private.member_eligible(actor) then
    raise exception using errcode = 'PT403', message = 'FORBIDDEN';
  end if;
  if not granted_value then
    perform 1 from public.profiles where user_id = actor for key share;
    if not found then return null; end if;
  end if;

  -- Serialize first-time decisions too, without relying on a row already existing.
  perform pg_advisory_xact_lock(hashtextextended('member-translation-consent:' || actor::text, 0));
  select * into previous from translation_private.consents
    where member_id = actor and policy_version = policy_version_value for update;
  if found and previous.granted = granted_value then
    return translation_private.consent_json(previous);
  end if;
  -- Revocation is allowed with disabled processing, obsolete policy or inactive profile.
  if not granted_value and previous.id is null then return null; end if;
  if granted_value and (select count(*) from translation_private.consent_events
    where member_id = actor and granted and decided_at > clock_timestamp() - interval '1 hour') >= 10 then
    raise exception using errcode = 'PT429', message = 'CONSENT_RATE_LIMITED';
  end if;
  insert into translation_private.consent_events(member_id, policy_version, granted)
    values (actor, policy_version_value, granted_value) returning * into receipt;
  insert into translation_private.consents(member_id, policy_version, id, granted, decided_at, revoked_at)
    values (actor, policy_version_value, receipt.id, granted_value, receipt.decided_at,
      case when granted_value then null else receipt.decided_at end)
    on conflict (member_id, policy_version) do update set
      id = excluded.id, granted = excluded.granted, decided_at = excluded.decided_at, revoked_at = excluded.revoked_at
    returning * into saved;
  return translation_private.consent_json(saved);
end;
$$;

-- Service-only primitive; actor must come from verified Auth, never from the request body.
-- It does not authorize content, dispatch inference or create a reusable spending permit.
create function public.debit_member_translation_budget(member_id_value uuid, policy_version_value text)
returns boolean language plpgsql security definer set search_path = pg_catalog
set statement_timeout = '10s' set lock_timeout = '3s' as $$
declare
  p translation_private.policy%rowtype;
  usage_day_value date;
  app_attempts integer;
  member_attempts integer;
begin
  if (auth.jwt()->>'role') is distinct from 'service_role' then
    raise exception using errcode = 'PT403', message = 'FORBIDDEN';
  end if;
  if member_id_value is null or policy_version_value is null then return false; end if;
  select * into p from translation_private.policy where singleton for share;
  if not found or not p.enabled or not p.member_processing_approved or not p.language_quality_approved
    or p.version is distinct from policy_version_value then return false; end if;
  if not translation_private.member_eligible(member_id_value) then return false; end if;
  perform 1 from translation_private.consents c where c.member_id = member_id_value
    and c.policy_version = p.version and c.granted and c.revoked_at is null for share;
  if not found then return false; end if;

  usage_day_value := (clock_timestamp() at time zone 'UTC')::date;
  -- Always lock application then member. No counters change unless both limits allow it.
  insert into translation_private.app_daily_usage(usage_day) values (usage_day_value) on conflict do nothing;
  select attempts into app_attempts from translation_private.app_daily_usage
    where usage_day = usage_day_value for update;
  insert into translation_private.member_daily_usage(usage_day, member_id)
    values (usage_day_value, member_id_value) on conflict do nothing;
  select attempts into member_attempts from translation_private.member_daily_usage
    where usage_day = usage_day_value and member_id = member_id_value for update;
  if app_attempts >= p.app_daily_limit or member_attempts >= p.member_daily_limit then return false; end if;
  update translation_private.app_daily_usage set attempts = attempts + 1 where usage_day = usage_day_value;
  update translation_private.member_daily_usage set attempts = attempts + 1
    where usage_day = usage_day_value and member_id = member_id_value;
  return true;
end;
$$;

revoke all on all tables in schema translation_private from public, anon, authenticated, service_role;
revoke all on all functions in schema translation_private from public, anon, authenticated, service_role;
revoke all on function public.member_translation_status() from public, anon, authenticated, service_role;
revoke all on function public.set_member_translation_consent(text, boolean) from public, anon, authenticated, service_role;
revoke all on function public.debit_member_translation_budget(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.member_translation_status() to authenticated;
grant execute on function public.set_member_translation_consent(text, boolean) to authenticated;
grant execute on function public.debit_member_translation_budget(uuid, text) to service_role;

commit;

-- C01/H01 additive candidate. Install only in an explicitly scoped environment.
begin;

alter table public.release_settings
  add column if not exists operator_details jsonb not null default '{}'::jsonb,
  add column if not exists operator_revision integer not null default 0 check (operator_revision >= 0);

create schema if not exists c01_operator_profile;
revoke all on schema c01_operator_profile from public, anon, authenticated, service_role;
create table if not exists c01_operator_profile.receipts (
  operation_id uuid primary key,
  actor_id uuid not null references public.profiles(user_id) on delete cascade,
  request_hash bytea not null,
  revision integer not null,
  created_at timestamptz not null default now()
);
alter table c01_operator_profile.receipts enable row level security;
revoke all on table c01_operator_profile.receipts from public, anon, authenticated, service_role;

create or replace function public.admin_update_operator_profile(command jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  fields constant text[] := array['legal_entity_name','legal_country','organization_type','registration_number',
    'address_line_1','address_line_2','postal_code','city','address_country','support_email','privacy_email','security_email',
    'support_owner','privacy_owner','security_owner','moderation_owner','child_safety_owner','support_hours','launch_countries'];
  limits constant integer[] := array[160,80,20,40,160,160,20,80,80,254,254,254,120,120,120,120,120,160,59];
  actor uuid := auth.uid();
  operation uuid;
  expected_revision integer;
  expected_time timestamptz;
  incoming jsonb;
  normalized jsonb := '{}'::jsonb;
  details jsonb;
  existing public.release_settings;
  receipt c01_operator_profile.receipts;
  request_hash bytea;
  value text;
  countries text[];
  changed text[] := '{}';
  previous jsonb;
  next_revision integer;
  i integer;
begin
  if actor is null or public.is_admin() is distinct from true
    or public.current_user_role() is distinct from 'super_admin'::public.user_role then
    raise exception 'OP_DENIED' using errcode = '42501';
  end if;
  if jsonb_typeof(command) is distinct from 'object' or octet_length(command::text) > 10000 then
    raise exception 'OP_INVALID' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_object_keys(command)) <> 4
    or not command ?& array['operationId','expectedUpdatedAt','expectedRevision','values']
    or jsonb_typeof(command->'operationId') is distinct from 'string'
    or (command->>'operationId') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    or jsonb_typeof(command->'expectedUpdatedAt') is distinct from 'string'
    or jsonb_typeof(command->'expectedRevision') is distinct from 'number'
    or (command->>'expectedRevision') !~ '^[0-9]{1,9}$'
    or jsonb_typeof(command->'values') is distinct from 'object' then
    raise exception 'OP_INVALID' using errcode = '22023';
  end if;
  begin
    operation := (command->>'operationId')::uuid;
    expected_revision := (command->>'expectedRevision')::integer;
    expected_time := (command->>'expectedUpdatedAt')::timestamptz;
    if not isfinite(expected_time) then raise exception 'invalid time'; end if;
  exception when others then raise exception 'OP_INVALID' using errcode = '22023'; end;
  incoming := command->'values';
  if (select count(*) from jsonb_object_keys(incoming)) <> cardinality(fields) or not incoming ?& fields then
    raise exception 'OP_INVALID' using errcode = '22023';
  end if;
  for i in 1..cardinality(fields) loop
    if jsonb_typeof(incoming->fields[i]) is distinct from 'string' then raise exception 'OP_INVALID' using errcode = '22023'; end if;
    value := incoming->>fields[i];
    if char_length(value) > limits[i] or value ~ '[[:cntrl:]<>]'
      or value ~ ( '[' || chr(127) || '-' || chr(159) || chr(8234) || '-' || chr(8238) || chr(8294) || '-' || chr(8297) || ']' ) then
      raise exception 'OP_INVALID' using errcode = '22023';
    end if;
    value := btrim(value);
    if fields[i] in ('support_email','privacy_email','security_email') and value <> '' and value !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
      raise exception 'OP_INVALID' using errcode = '22023';
    end if;
    normalized := normalized || jsonb_build_object(fields[i], value);
  end loop;
  if normalized->>'organization_type' not in ('','individual','company','organization') then raise exception 'OP_INVALID' using errcode = '22023'; end if;
  value := upper(normalized->>'launch_countries');
  if value <> '' then
    countries := regexp_split_to_array(value, '[[:space:]]*,[[:space:]]*');
    if cardinality(countries) > 15 or exists(select 1 from unnest(countries) c where c !~ '^[A-Z]{2}$')
      or (select count(distinct c) from unnest(countries) c) <> cardinality(countries) then
      raise exception 'OP_INVALID' using errcode = '22023';
    end if;
    normalized := normalized || jsonb_build_object('launch_countries', array_to_string(countries, ', '));
  end if;
  request_hash := sha256(convert_to(jsonb_build_object('actor', actor, 'command', command)::text, 'UTF8'));
  select * into existing from public.release_settings where environment = 'production' for update;
  if not found then raise exception 'OP_NOT_CONFIGURED'; end if;
  select * into receipt from c01_operator_profile.receipts where operation_id = operation;
  if found then
    if receipt.actor_id <> actor or receipt.request_hash <> request_hash then raise exception 'OP_REPLAY_CONFLICT' using errcode = '40001'; end if;
    return jsonb_build_object('operationId', operation, 'revision', receipt.revision);
  end if;
  if existing.updated_at <> expected_time or existing.operator_revision <> expected_revision then
    raise exception 'OP_CONFLICT' using errcode = '40001';
  end if;
  if existing.release_stage in ('candidate','production') and
    (normalized->>'legal_entity_name' = '' or normalized->>'legal_country' = '' or normalized->>'support_email' = '') then
    raise exception 'OP_REQUIRED' using errcode = '22023';
  end if;
  previous := existing.operator_details || jsonb_build_object('legal_entity_name',coalesce(existing.legal_entity_name,''),
    'legal_country',coalesce(existing.legal_country,''),'support_email',coalesce(existing.support_email,''));
  select coalesce(array_agg(k order by k),'{}'::text[]) into changed from unnest(fields) k
    where coalesce(previous->>k,'') is distinct from normalized->>k;
  if cardinality(changed) = 0 or existing.operator_revision >= 999999999 then raise exception 'OP_INVALID' using errcode = '22023'; end if;
  details := normalized - array['legal_entity_name','legal_country','support_email'];
  next_revision := existing.operator_revision + 1;
  update public.release_settings set legal_entity_name = nullif(normalized->>'legal_entity_name',''),
    legal_country = nullif(normalized->>'legal_country',''), support_email = nullif(normalized->>'support_email',''),
    operator_details = details, operator_revision = next_revision, updated_by = actor
    where environment = 'production';
  insert into c01_operator_profile.receipts(operation_id,actor_id,request_hash,revision)
    values(operation,actor,request_hash,next_revision);
  insert into public.admin_actions(admin_id,action,target_type,target_id,metadata)
    values(actor,'operator_profile_updated','release_settings',null,
      jsonb_build_object('operation_id',operation,'revision',next_revision,'changed_fields',changed,'publication',false));
  return jsonb_build_object('operationId',operation,'revision',next_revision);
end;
$$;

revoke all on function public.admin_update_operator_profile(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.admin_update_operator_profile(jsonb) to authenticated;
commit;

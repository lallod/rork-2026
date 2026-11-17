-- C01 candidate only. No target is seeded; installation and target binding are separate.
begin;
create schema c01_integration_assurance;
revoke all on schema c01_integration_assurance from public, anon, authenticated, service_role;

create table c01_integration_assurance.target (
  singleton boolean primary key default true check (singleton),
  project_ref text not null check (project_ref ~ '^[a-z0-9]{20}$'),
  environment text not null check (environment in ('staging', 'production'))
);
create table c01_integration_assurance.integrations (
  integration_id text primary key check (integration_id in ('supabase','email','google','apple','payments','push','builds','monitoring','hosting')),
  revision integer not null default 0 check (revision between 0 and 999999999),
  details jsonb not null default '{"ownerName":null,"expiryState":"unknown","expiresOn":null}',
  updated_at timestamptz
);
create table c01_integration_assurance.events (
  integration_id text not null references c01_integration_assurance.integrations,
  revision integer not null,
  operation_id uuid not null,
  request_hash bytea not null,
  action text not null check (action in ('set_details','record_test')),
  data jsonb not null,
  recorded_at timestamptz not null,
  recorded_by uuid not null,
  receipt jsonb not null,
  primary key (integration_id, revision),
  unique (integration_id, operation_id)
);
alter table c01_integration_assurance.target enable row level security;
alter table c01_integration_assurance.integrations enable row level security;
alter table c01_integration_assurance.events enable row level security;
revoke all on all tables in schema c01_integration_assurance from public, anon, authenticated, service_role;
insert into c01_integration_assurance.integrations(integration_id)
select unnest(array['supabase','email','google','apple','payments','push','builds','monitoring','hosting']);

create function c01_integration_assurance.validate_target(target jsonb, writing boolean)
returns void language plpgsql set search_path = '' as $$
declare configured c01_integration_assurance.target;
begin
  if auth.uid() is null or public.is_admin() is distinct from true
    or (writing and public.current_user_role() is distinct from 'super_admin'::public.user_role) then
    raise exception 'C01_DENIED' using errcode = '42501';
  end if;
  if target is null or jsonb_typeof(target) <> 'object' or
    (select count(*) from jsonb_object_keys(target)) <> 2 or
    jsonb_typeof(target->'projectRef') is distinct from 'string' or
    jsonb_typeof(target->'environment') is distinct from 'string' then
    raise exception 'C01_INVALID' using errcode = '22023';
  end if;
  select * into configured from c01_integration_assurance.target where singleton for share;
  if not found then raise exception 'C01_NOT_CONFIGURED'; end if;
  if target->>'projectRef' is distinct from configured.project_ref or
     target->>'environment' is distinct from configured.environment then
    raise exception 'C01_TARGET_MISMATCH' using errcode = '22023';
  end if;
end;
$$;

create function c01_integration_assurance.validate_data(action text, data jsonb)
returns void language plpgsql set search_path = '' as $$
declare v text; d date; stamp timestamptz;
begin
  if data is null or jsonb_typeof(data) <> 'object' then raise exception 'C01_INVALID' using errcode = '22023'; end if;
  if action = 'set_details' then
    if (select count(*) from jsonb_object_keys(data)) <> 3 or
      not (data ?& array['ownerName','expiryState','expiresOn']) or
      data->>'expiryState' not in ('unknown','not_applicable','date') or
      jsonb_typeof(data->'expiryState') <> 'string' then raise exception 'C01_INVALID' using errcode = '22023'; end if;
    if data->'ownerName' <> 'null'::jsonb then
      v := data->>'ownerName';
      if jsonb_typeof(data->'ownerName') <> 'string' or char_length(v) not between 2 and 80 or v <> btrim(v)
        or v !~ U&'^[A-Za-z\00C0-\D7FF\E000-\FFFF\+010000-\+10FFFF][A-Za-z .''\00C0-\D7FF\E000-\FFFF\+010000-\+10FFFF-]*$'
        or v ~ U&'[\034F\061C\1680\180E\2000-\200F\2028-\202F\205F\2060-\206F\3000\FEFF\+0E0000-\+0E007F]' or
        v ~* '(private[ _-]?key|password|secret|token|bearer|sk_|sb_secret_|ghp_|gho_|sntrys_)' then
        raise exception 'C01_INVALID' using errcode = '22023';
      end if;
    end if;
    if data->>'expiryState' = 'date' then
      v := data->>'expiresOn';
      if jsonb_typeof(data->'expiresOn') is distinct from 'string' or v !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' then
        raise exception 'C01_INVALID' using errcode = '22023'; end if;
      begin d := v::date; exception when others then raise exception 'C01_INVALID' using errcode = '22023'; end;
      if to_char(d,'YYYY-MM-DD') <> v then raise exception 'C01_INVALID' using errcode = '22023'; end if;
    elsif data->'expiresOn' <> 'null'::jsonb then raise exception 'C01_INVALID' using errcode = '22023'; end if;
  elsif action = 'record_test' then
    if (select count(*) from jsonb_object_keys(data)) <> 6 or
      not (data ?& array['kind','outcome','testedAt','candidateHash','evidencePath','evidenceHash']) or
      exists(select 1 from jsonb_each(data) where jsonb_typeof(value) <> 'string') or
      data->>'kind' not in ('connection','end_to_end') or data->>'outcome' not in ('passed','failed','blocked') or
      data->>'candidateHash' !~ '^[a-f0-9]{64}$' or data->>'evidenceHash' !~ '^[a-f0-9]{64}$' then
      raise exception 'C01_INVALID' using errcode = '22023'; end if;
    v := data->>'evidencePath';
    if char_length(v) > 240 or v !~ '^docs/verification/[a-z0-9][a-z0-9_/-]*\.(json|md|png|pdf|txt|log)$'
      or v like '%//%' or v ~* '(private[ _-]?key|password|secret|token|bearer|sk_|sb_secret_|ghp_|gho_|sntrys_)' then
      raise exception 'C01_INVALID' using errcode = '22023'; end if;
    v := data->>'testedAt';
    if v !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$' then raise exception 'C01_INVALID' using errcode = '22023'; end if;
    begin stamp := v::timestamptz; exception when others then raise exception 'C01_INVALID' using errcode = '22023'; end;
    if to_char(stamp at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') <> v or stamp > clock_timestamp() then
      raise exception 'C01_INVALID' using errcode = '22023'; end if;
  else raise exception 'C01_INVALID' using errcode = '22023'; end if;
end;
$$;

create function public.admin_record_integration_assurance(target jsonb, command jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare current_row c01_integration_assurance.integrations; previous c01_integration_assurance.events;
  request_hash bytea; receipt jsonb; stamp timestamptz; actor uuid; operation uuid; expected integer; action text;
begin
  perform c01_integration_assurance.validate_target(target, true);
  if command is null or jsonb_typeof(command) <> 'object' or octet_length(command::text) > 4096 then
    raise exception 'C01_INVALID' using errcode = '22023'; end if;
  if (select count(*) from jsonb_object_keys(command)) <> 5 or
    not (command ?& array['integrationId','operationId','expectedRevision','action','data']) or
    jsonb_typeof(command->'integrationId') is distinct from 'string' or
    jsonb_typeof(command->'operationId') is distinct from 'string' or
    jsonb_typeof(command->'action') is distinct from 'string' or
    jsonb_typeof(command->'expectedRevision') is distinct from 'number' or
    command->>'operationId' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' or
    command->>'expectedRevision' !~ '^(0|[1-9][0-9]{0,8})$' then
    raise exception 'C01_INVALID' using errcode = '22023'; end if;
  action := command->>'action';
  perform c01_integration_assurance.validate_data(action, command->'data');
  actor := auth.uid(); operation := (command->>'operationId')::uuid; expected := (command->>'expectedRevision')::integer;
  request_hash := sha256(convert_to(jsonb_build_object('target',target,'command',command,'actor',actor)::text,'UTF8'));
  select * into current_row from c01_integration_assurance.integrations where integration_id = command->>'integrationId' for update;
  if not found then raise exception 'C01_INVALID' using errcode = '22023'; end if;
  select * into previous from c01_integration_assurance.events
    where integration_id = current_row.integration_id and operation_id = operation;
  if found then
    if previous.request_hash <> request_hash then raise exception 'C01_REPLAY_CONFLICT' using errcode = '40001'; end if;
    return previous.receipt;
  end if;
  if expected <> current_row.revision then raise exception 'C01_REVISION_CONFLICT' using errcode = '40001'; end if;
  if current_row.revision = 999999999 then raise exception 'C01_REVISION_LIMIT'; end if;
  stamp := date_trunc('milliseconds',clock_timestamp());
  receipt := jsonb_build_object('schemaVersion',1,'scope',target,'integrationId',current_row.integration_id,
    'operationId',operation,'revision',current_row.revision + 1,'recordedAt',to_char(stamp at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
  update c01_integration_assurance.integrations set revision = current_row.revision + 1, updated_at = stamp,
    details = case when action = 'set_details' then command->'data' else current_row.details end
    where integration_id = current_row.integration_id;
  insert into c01_integration_assurance.events values
    (current_row.integration_id,current_row.revision + 1,operation,request_hash,action,command->'data',stamp,actor,receipt);
  insert into public.admin_actions(admin_id,action,target_type,metadata) values
    (actor,'integration_assurance_recorded','integration_assurance',jsonb_build_object('integration_id',current_row.integration_id,
     'environment',target->>'environment','project_ref',target->>'projectRef','revision',current_row.revision + 1,'operation_id',operation,'kind',action));
  return receipt;
end;
$$;

create function public.admin_read_integration_assurance(target jsonb, integration_id text, before_revision integer default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare current_row c01_integration_assurance.integrations; history jsonb; next_before integer;
begin
  perform c01_integration_assurance.validate_target(target, false);
  if before_revision is not null and (before_revision < 1 or before_revision > 999999999) then
    raise exception 'C01_INVALID' using errcode = '22023'; end if;
  select * into current_row from c01_integration_assurance.integrations i where i.integration_id = $2 for share;
  if not found then raise exception 'C01_INVALID' using errcode = '22023'; end if;
  select coalesce(jsonb_agg(entry order by revision desc),'[]'::jsonb) into history from (
    select e.revision, jsonb_build_object('revision',e.revision,'operationId',e.operation_id,'action',e.action,'data',e.data,
      'recordedBy',e.recorded_by,'recordedAt',to_char(e.recorded_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) entry
    from c01_integration_assurance.events e where e.integration_id = $2 and ($3 is null or e.revision < $3)
    order by e.revision desc limit 21
  ) page;
  if jsonb_array_length(history) = 21 then history := history - 20; next_before := (history->19->>'revision')::integer; end if;
  return jsonb_build_object('schemaVersion',1,'scope',target,'integrationId',current_row.integration_id,'revision',current_row.revision,
    'details',current_row.details,'updatedAt',to_char(current_row.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'history',history,'nextBeforeRevision',next_before,'evidenceVerification','operator_reference_only');
end;
$$;
revoke all on all functions in schema c01_integration_assurance from public, anon, authenticated, service_role;
revoke all on function public.admin_record_integration_assurance(jsonb,jsonb) from public, anon, authenticated, service_role;
revoke all on function public.admin_read_integration_assurance(jsonb,text,integer) from public, anon, authenticated, service_role;
grant execute on function public.admin_record_integration_assurance(jsonb,jsonb) to authenticated;
grant execute on function public.admin_read_integration_assurance(jsonb,text,integer) to authenticated;
commit;

-- C01 private account metadata extension. No provider changes, targets or account emails are seeded.
-- Requires the existing c01_integration_assurance storage contract. Apply separately from production.
begin;
create table c01_integration_assurance.account_state (
  singleton boolean primary key default true check (singleton),
  revision integer not null default 0 check (revision between 0 and 999999999)
);
insert into c01_integration_assurance.account_state(singleton) values(true);
create table c01_integration_assurance.accounts (id uuid primary key, record jsonb not null);
create table c01_integration_assurance.account_events (
  revision integer primary key, operation_id uuid not null unique, request_hash bytea not null,
  record jsonb not null, recorded_at timestamptz not null, recorded_by uuid not null, receipt jsonb not null
);
alter table c01_integration_assurance.account_state enable row level security;
alter table c01_integration_assurance.accounts enable row level security;
alter table c01_integration_assurance.account_events enable row level security;
revoke all on c01_integration_assurance.account_state, c01_integration_assurance.accounts,
  c01_integration_assurance.account_events from public, anon, authenticated, service_role;

create function c01_integration_assurance.validate_account(target jsonb, data jsonb)
returns void language plpgsql set search_path = '' as $$
declare k text; v text; d date; item jsonb; host text; kind text; raw text; allowed jsonb; max_len integer;
begin
  if data is null or jsonb_typeof(data) <> 'object' or
    (select count(*) from jsonb_object_keys(data)) <> 17 or not (data ?& array[
    'id','provider','name','status','project','accountEmail','username','loginMethod','role','ownerName',
    'purpose','secretStoreRef','verifiedOn','evidencePath','expiryState','expiresOn','links']) then
    raise exception 'C01_INVALID' using errcode='22023';
  end if;
  for k,v in select key,value #>> '{}' from jsonb_each(data) where key <> 'links' loop
    if data->k = 'null'::jsonb then
      if k in ('id','provider','name','status','loginMethod','expiryState') then raise exception 'C01_INVALID' using errcode='22023'; end if;
    else
      max_len := case k when 'accountEmail' then 254 when 'purpose' then 240 when 'evidencePath' then 240
        when 'secretStoreRef' then 120 when 'ownerName' then 80 when 'role' then 80 else 100 end;
      if jsonb_typeof(data->k) <> 'string' or char_length(v) not between 1 and max_len or v <> btrim(v)
        or v ~ U&'[\0001-\001F\007F\034F\061C\180E\200B-\200F\2028-\202F\2060-\206F\FEFF]'
        or v ~* '(-----BEGIN|\mBearer[[:space:]]|\m(sk_|sb_secret_|ghp_|gho_|sntrys_|sbp_)|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.)'
        then raise exception 'C01_INVALID' using errcode='22023'; end if;
    end if;
  end loop;
  if data->>'id' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    or data->>'status' not in ('unknown','configured','active','suspended','evaluated','retired')
    or data->>'loginMethod' not in ('unknown','email','google','github','apple','sso','service_account','no_account')
    or data->>'expiryState' not in ('unknown','not_applicable','date')
    then raise exception 'C01_INVALID' using errcode='22023'; end if;
  if data->'accountEmail' <> 'null'::jsonb and data->>'accountEmail' !~ '^[A-Za-z0-9.!#$&''*+/=?^_`{|}~-]+@[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,63}$'
    then raise exception 'C01_INVALID' using errcode='22023'; end if;
  if data->>'loginMethod' = 'no_account' and (data->'accountEmail' <> 'null'::jsonb or data->'username' <> 'null'::jsonb)
    then raise exception 'C01_INVALID' using errcode='22023'; end if;
  foreach k in array array['verifiedOn','expiresOn'] loop
    if data->k <> 'null'::jsonb then
      v := data->>k;
      if v !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' then raise exception 'C01_INVALID' using errcode='22023'; end if;
      begin d := v::date; exception when others then raise exception 'C01_INVALID' using errcode='22023'; end;
      if to_char(d,'YYYY-MM-DD') <> v then raise exception 'C01_INVALID' using errcode='22023'; end if;
    end if;
  end loop;
  if (data->>'expiryState' = 'date') <> (data->'expiresOn' <> 'null'::jsonb) then raise exception 'C01_INVALID' using errcode='22023'; end if;
  v := data->>'evidencePath';
  if v is not null and (v !~ '^docs/verification/[a-z0-9][a-z0-9_/-]*\.(json|md|png|pdf|txt|log)$' or v like '%//%')
    then raise exception 'C01_INVALID' using errcode='22023'; end if;
  allowed := '{"supabase":["supabase.com"],"cloudflare":["dash.cloudflare.com","developers.cloudflare.com"],
    "expo":["expo.dev","docs.expo.dev"],"github":["github.com","docs.github.com"],
    "google":["console.cloud.google.com","docs.cloud.google.com","accounts.google.com"],
    "firebase":["console.firebase.google.com","firebase.google.com","console.cloud.google.com"],
    "apple":["developer.apple.com","account.apple.com"],"appstore":["appstoreconnect.apple.com","developer.apple.com"],
    "play":["play.google.com","developer.android.com"],"revenuecat":["app.revenuecat.com","www.revenuecat.com"],
    "sentry":["kurdlove.sentry.io","sentry.io","docs.sentry.io"],"email":["supabase.com","app.brevo.com","mail.google.com"],
    "maps":["www.openstreetmap.org","nominatim.openstreetmap.org","photon.komoot.io","console.cloud.google.com"],
    "translation":["dash.cloudflare.com","portal.azure.com","api.cognitive.microsofttranslator.com"],
    "render":["dashboard.render.com","render.com"],"drive":["drive.google.com"],
    "microsoft":["account.microsoft.com","www.microsoft365.com","excel.cloud.microsoft","onedrive.live.com"],
    "font":["www.kurdfonts.com","kurdfonts.com"]}'::jsonb;
  if not (allowed ? (data->>'provider')) or jsonb_typeof(data->'links') is distinct from 'array'
    then raise exception 'C01_INVALID' using errcode='22023'; end if;
  if jsonb_array_length(data->'links') > 12 then raise exception 'C01_INVALID' using errcode='22023'; end if;
  if (select count(distinct value->>'url') from jsonb_array_elements(data->'links')) <> jsonb_array_length(data->'links')
    then raise exception 'C01_INVALID' using errcode='22023'; end if;
  for item in select value from jsonb_array_elements(data->'links') loop
    if jsonb_typeof(item) <> 'object' then raise exception 'C01_INVALID' using errcode='22023'; end if;
    if (select count(*) from jsonb_object_keys(item)) <> 2 or not (item ?& array['kind','url'])
      or jsonb_typeof(item->'kind') is distinct from 'string' or jsonb_typeof(item->'url') is distinct from 'string'
      then raise exception 'C01_INVALID' using errcode='22023'; end if;
    raw := item->>'url'; kind := item->>'kind';
    if kind not in ('portal','project','api','public','callback','webhook','docs','local') or char_length(raw) > 500
      or raw !~ '^[!-~]+$' or raw ~ '[@%#\\]' or raw ~ '/\.{1,2}(/|$)' or raw ~* '/(object/sign|auth/v1/verify)(/|$)'
      then raise exception 'C01_INVALID' using errcode='22023'; end if;
    if kind = 'local' then
      if raw !~ '^http://(localhost|127\.0\.0\.1)(:[0-9]{1,5})?(/[^?#]*)?$' then raise exception 'C01_INVALID' using errcode='22023'; end if;
      v := substring(raw from '^http://[^/:]+:([0-9]+)');
      if v is not null and v::integer > 65535 then raise exception 'C01_INVALID' using errcode='22023'; end if;
    else
      if raw !~ '^https://[a-z0-9.-]+(/[^?#]*)?(\?project=[a-z0-9-]{1,100})?$' then raise exception 'C01_INVALID' using errcode='22023'; end if;
      host := substring(raw from '^https://([^/?]+)');
      if position('?' in raw) > 0 and host not in ('console.cloud.google.com','console.firebase.google.com') then raise exception 'C01_INVALID' using errcode='22023'; end if;
      if not ((allowed->(data->>'provider')) ? host) and not (
        kind in ('api','public','callback','webhook') and (host = (target->>'projectRef') || '.supabase.co'
        or host ~ '^kurdlove(-[a-z0-9-]+)?\.pages\.dev$' or host ~ '^kurdlove-[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$'))
        then raise exception 'C01_INVALID' using errcode='22023'; end if;
    end if;
  end loop;
end;
$$;

create function public.admin_record_integration_account(target jsonb, command jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare current_revision integer; previous c01_integration_assurance.account_events; op uuid; actor uuid;
  expected integer; digest bytea; receipt jsonb; stamp timestamptz; record_id uuid;
begin
  perform c01_integration_assurance.validate_target(target, true);
  if command is null or jsonb_typeof(command) <> 'object' or octet_length(command::text) > 16384 then raise exception 'C01_INVALID' using errcode='22023'; end if;
  if (select count(*) from jsonb_object_keys(command)) <> 3 or not (command ?& array['operationId','expectedRevision','record'])
    or jsonb_typeof(command->'operationId') is distinct from 'string'
    or command->>'operationId' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    or jsonb_typeof(command->'expectedRevision') is distinct from 'number' or command->>'expectedRevision' !~ '^(0|[1-9][0-9]{0,8})$'
    then raise exception 'C01_INVALID' using errcode='22023'; end if;
  perform c01_integration_assurance.validate_account(target,command->'record');
  op := (command->>'operationId')::uuid; actor := auth.uid(); expected := (command->>'expectedRevision')::integer;
  record_id := (command->'record'->>'id')::uuid;
  digest := sha256(convert_to(jsonb_build_object('target',target,'command',command,'actor',actor)::text,'UTF8'));
  select revision into current_revision from c01_integration_assurance.account_state where singleton for update;
  if not found then raise exception 'C01_NOT_CONFIGURED'; end if;
  select * into previous from c01_integration_assurance.account_events where operation_id = op;
  if found then
    if previous.request_hash <> digest then raise exception 'C01_REPLAY_CONFLICT' using errcode='40001'; end if;
    return previous.receipt;
  end if;
  if current_revision <> expected then raise exception 'C01_REVISION_CONFLICT' using errcode='40001'; end if;
  if current_revision = 999999999 then raise exception 'C01_REVISION_LIMIT'; end if;
  if not exists(select 1 from c01_integration_assurance.accounts where id = record_id)
    and (select count(*) from c01_integration_assurance.accounts) >= 100 then raise exception 'C01_REGISTRY_LIMIT'; end if;
  stamp := date_trunc('milliseconds',clock_timestamp());
  receipt := jsonb_build_object('schemaVersion',1,'scope',target,'operationId',op,'recordId',record_id,
    'revision',current_revision+1,'recordedAt',to_char(stamp at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
  insert into c01_integration_assurance.accounts values(record_id,command->'record')
    on conflict(id) do update set record = excluded.record;
  update c01_integration_assurance.account_state set revision = current_revision+1 where singleton;
  insert into c01_integration_assurance.account_events values(current_revision+1,op,digest,command->'record',stamp,actor,receipt);
  -- The general admin audit must not expose the private account email or URL values.
  insert into public.admin_actions(admin_id,action,target_type,metadata) values(actor,'integration_account_recorded','integration_account',
    jsonb_build_object('record_id',record_id,'revision',current_revision+1,'operation_id',op,'project_ref',target->>'projectRef','environment',target->>'environment'));
  return receipt;
end;
$$;

create function public.admin_read_integration_accounts(target jsonb, before_revision integer default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare current_revision integer; records jsonb; history jsonb; next_before integer;
begin
  -- Private contact/account records require superadmin for reading as well as writing.
  perform c01_integration_assurance.validate_target(target, true);
  if before_revision is not null and (before_revision < 1 or before_revision > 999999999) then raise exception 'C01_INVALID' using errcode='22023'; end if;
  select revision into current_revision from c01_integration_assurance.account_state where singleton for share;
  if not found then raise exception 'C01_NOT_CONFIGURED'; end if;
  select coalesce(jsonb_agg(record order by id),'[]'::jsonb) into records from c01_integration_assurance.accounts;
  select coalesce(jsonb_agg(entry order by revision desc),'[]'::jsonb) into history from (
    select revision,jsonb_build_object('revision',revision,'record',record,'recordedBy',recorded_by,
      'recordedAt',to_char(recorded_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) entry
    from c01_integration_assurance.account_events where before_revision is null or revision < before_revision order by revision desc limit 21
  ) page;
  if jsonb_array_length(history) = 21 then history := history - 20; next_before := (history->19->>'revision')::integer; end if;
  return jsonb_build_object('schemaVersion',1,'scope',target,'revision',current_revision,'records',records,'history',history,'nextBeforeRevision',next_before);
end;
$$;
revoke all on function c01_integration_assurance.validate_account(jsonb,jsonb) from public, anon, authenticated, service_role;
revoke all on function public.admin_record_integration_account(jsonb,jsonb) from public, anon, authenticated, service_role;
revoke all on function public.admin_read_integration_accounts(jsonb,integer) from public, anon, authenticated, service_role;
grant execute on function public.admin_record_integration_account(jsonb,jsonb) to authenticated;
grant execute on function public.admin_read_integration_accounts(jsonb,integer) to authenticated;
commit;

do $$ begin
  if current_database() <> 'postgres' or current_user <> 'postgres'
    or current_setting('transaction_read_only') <> 'off'
    or current_setting('kurdlove.c02.target_ref', true) is distinct from 'jajzwkfwuoxkvisvznet' then
    raise exception 'C02_APPROVED_STAGING_TRANSACTION_REQUIRED';
  end if;
end $$;
do $$ begin
  if to_regnamespace('language_private') is not null or exists (
    select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in ('admin_language_draft_command','admin_language_draft_read')
  ) then raise exception 'C02_INSTALLATION_ALREADY_PRESENT'; end if;
end $$;

create schema language_private;
revoke all on schema language_private from public, anon, authenticated, service_role;

create table language_private.catalog_versions (
  id uuid primary key default gen_random_uuid(),
  locale text not null,
  catalog_hash text not null check (catalog_hash ~ '^[0-9a-f]{64}$' and length(catalog_hash) = 64),
  mapping_hash text not null check (mapping_hash ~ '^[0-9a-f]{64}$' and length(mapping_hash) = 64),
  entries jsonb not null check (jsonb_typeof(entries) = 'object' and octet_length(entries::text) <= 33554432),
  created_at timestamptz not null default clock_timestamp(),
  unique (locale, catalog_hash, mapping_hash),
  unique (locale, id)
);
create table language_private.registry (
  locale text primary key,
  catalog_id uuid not null,
  draft_enabled boolean not null default false,
  foreign key (locale, catalog_id) references language_private.catalog_versions(locale, id)
);
create table language_private.drafts (
  id uuid primary key default gen_random_uuid(),
  catalog_id uuid not null references language_private.catalog_versions(id),
  created_by uuid not null,
  revision bigint not null check (revision > 0 and revision < 9007199254740991),
  created_at timestamptz not null default clock_timestamp()
);
create table language_private.revisions (
  draft_id uuid not null references language_private.drafts(id),
  revision bigint not null check (revision > 0 and revision < 9007199254740991),
  state text not null check (state in ('draft', 'submitted', 'approved', 'archived')),
  cells jsonb not null check (jsonb_typeof(cells) = 'object' and octet_length(cells::text) <= 33554432),
  snapshot_hash text not null check (length(snapshot_hash) = 64),
  actor_id uuid not null,
  reason text,
  created_at timestamptz not null default clock_timestamp(),
  primary key (draft_id, revision)
);
alter table language_private.drafts add constraint draft_current_revision
  foreign key (id, revision) references language_private.revisions(draft_id, revision)
  deferrable initially deferred;

create table language_private.receipts (
  actor_id uuid not null,
  request_id uuid not null,
  intent_hash text not null check (length(intent_hash) = 64),
  original_request_id uuid not null,
  result jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (actor_id, request_id),
  foreign key (actor_id, original_request_id) references language_private.receipts(actor_id, request_id)
    deferrable initially deferred
);
create index language_receipt_rate on language_private.receipts(actor_id, created_at);
create table language_private.create_intents (
  actor_id uuid not null,
  intent_hash text not null,
  request_id uuid not null,
  primary key (actor_id, intent_hash),
  foreign key (actor_id, request_id) references language_private.receipts(actor_id, request_id)
    deferrable initially deferred
);

create function language_private.immutable_row() returns trigger
language plpgsql set search_path = pg_catalog as $$
begin
  raise exception using errcode = 'PT403', message = 'IMMUTABLE_HISTORY';
end;
$$;
create trigger immutable_catalog before update or delete on language_private.catalog_versions
  for each row execute function language_private.immutable_row();
create trigger immutable_revision before update or delete on language_private.revisions
  for each row execute function language_private.immutable_row();
create trigger immutable_receipt before update or delete on language_private.receipts
  for each row execute function language_private.immutable_row();
create trigger immutable_intent before update or delete on language_private.create_intents
  for each row execute function language_private.immutable_row();

create function language_private.exact_keys(value jsonb, keys text[]) returns boolean
language sql immutable set search_path = pg_catalog as $$
  select case when jsonb_typeof(value) = 'object' then
    (select array_agg(key order by key collate "C") from jsonb_object_keys(value) as key) =
    (select array_agg(key order by key collate "C") from unnest(keys) as key)
    else false end;
$$;
create function language_private.text_ok(value jsonb, max_units integer, allow_empty boolean default false)
returns boolean language sql immutable set search_path = pg_catalog as $$
  select case when jsonb_typeof(value) = 'string' then
    not ((value #>> '{}') ~ U&'[\0001-\0008\000B\000C\000E-\001F\FFFE\FFFF]')
    and (select coalesce(sum(case when ascii(ch) > 65535 then 2 else 1 end), 0)
      from regexp_split_to_table(value #>> '{}', '') as ch) <= max_units
    and (allow_empty or regexp_replace(value #>> '{}',
      U&'[\0009\000A\000D\0020\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]', '', 'g') <> '')
    else false end;
$$;
create function language_private.uuid_ok(value jsonb) returns boolean
language sql immutable set search_path = pg_catalog as $$
  select coalesce(jsonb_typeof(value) = 'string' and length(value #>> '{}') = 36
    and (value #>> '{}') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$', false);
$$;
create function language_private.digest(value jsonb) returns text
language sql immutable strict set search_path = pg_catalog as $$
  select encode(sha256(convert_to(value::text, 'UTF8')), 'hex');
$$;
create function language_private.parameters(value text) returns text[]
language sql immutable set search_path = pg_catalog as $$
  select coalesce(array_agg(matches[1] order by matches[1] collate "C"), '{}'::text[])
  from regexp_matches(value, '(\{\{?[A-Za-z0-9_]+\}?\})', 'g') as matches;
$$;

create function language_private.require_admin() returns uuid
language plpgsql security definer set search_path = pg_catalog as $$
declare actor uuid := auth.uid();
begin
  if actor is null then raise exception using errcode = 'PT401', message = 'UNAUTHORIZED'; end if;
  if (auth.jwt()->>'aal') is distinct from 'aal2' or (auth.jwt()->>'role') is distinct from 'authenticated' then
    raise exception using errcode = 'PT403', message = 'FORBIDDEN';
  end if;
  perform 1 from public.profiles p where p.user_id = actor and p.role::text = 'super_admin'
    and p.status::text = 'active' and p.deleted_at is null and p.is_synthetic_user is not true for share;
  if not found then raise exception using errcode = 'PT403', message = 'FORBIDDEN'; end if;
  return actor;
end;
$$;

create function public.admin_language_draft_command(payload jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog
set statement_timeout = '10s' set lock_timeout = '3s' as $$
<<cmd>>
declare
  actor uuid;
  request_id uuid;
  op text;
  intent jsonb;
  intent_hash text;
  draft_id uuid;
  expected_revision bigint;
  current_revision language_private.revisions%rowtype;
  draft language_private.drafts%rowtype;
  catalog language_private.catalog_versions%rowtype;
  registry language_private.registry%rowtype;
  receipt language_private.receipts%rowtype;
  original_id uuid;
  item jsonb;
  entry jsonb;
  cell_key text;
  base_value text;
  new_cells jsonb := '{}'::jsonb;
  next_state text := 'draft';
  next_revision bigint := 1;
  audit_id uuid;
  snapshot_hash text;
  committed_at timestamptz;
  result jsonb;
  allowed text[] := array['format','requestId','operation'];
begin
  actor := language_private.require_admin();
  if jsonb_typeof(payload) is distinct from 'object' then
    raise exception using errcode = 'PT400', message = 'INVALID_REQUEST';
  end if;
  if octet_length(payload::text) > 4194304 then
    raise exception using errcode = 'PT413', message = 'REQUEST_TOO_LARGE';
  end if;
  op := payload->>'operation';
  if payload->>'format' is distinct from 'kurdlove.language-draft.v1' or
    not language_private.uuid_ok(payload->'requestId') then
    raise exception using errcode = 'PT400', message = 'INVALID_REQUEST';
  end if;
  request_id := (payload->>'requestId')::uuid;
  if op = 'create' then allowed := allowed || array['base','changes'];
  elsif op in ('edit','submit','approve','reopen','archive') then
    allowed := allowed || array['draftId','expectedRevision'];
    if op = 'edit' then allowed := allowed || array['base','changes'];
    elsif op = 'approve' then allowed := allowed || array['reviewEvidenceId'];
    elsif op in ('reopen','archive') then allowed := allowed || array['reason']; end if;
    if not language_private.uuid_ok(payload->'draftId') or
      jsonb_typeof(payload->'expectedRevision') is distinct from 'number' then
      raise exception using errcode = 'PT400', message = 'INVALID_REQUEST';
    end if;
    if (payload->>'expectedRevision')::numeric < 1 or (payload->>'expectedRevision')::numeric >= 9007199254740991
      or trunc((payload->>'expectedRevision')::numeric) <> (payload->>'expectedRevision')::numeric then
      raise exception using errcode = 'PT400', message = 'INVALID_REQUEST';
    end if;
    draft_id := (payload->>'draftId')::uuid;
    expected_revision := (payload->>'expectedRevision')::numeric::bigint;
  else raise exception using errcode = 'PT400', message = 'INVALID_REQUEST'; end if;
  if not coalesce(language_private.exact_keys(payload, allowed), false) then
    raise exception using errcode = 'PT400', message = 'INVALID_REQUEST';
  end if;
  if op in ('reopen','archive') and not coalesce(language_private.text_ok(payload->'reason',1000),false) then
    raise exception using errcode = 'PT400', message = 'INVALID_REQUEST';
  end if;
  if op = 'approve' and not language_private.uuid_ok(payload->'reviewEvidenceId') then
    raise exception using errcode = 'PT400', message = 'INVALID_REQUEST';
  end if;
  intent := payload - 'requestId';
  if op <> 'create' then intent := jsonb_set(intent, '{expectedRevision}', to_jsonb(expected_revision)); end if;
  if op in ('create','edit') then
    if not coalesce(language_private.exact_keys(payload->'base', array['locale','catalogHash','mappingHash']),false)
      or not coalesce(language_private.text_ok(payload->'base'->'locale',64),false)
      or jsonb_typeof(payload->'changes') is distinct from 'array' then
      raise exception using errcode = 'PT400', message = 'INVALID_REQUEST';
    end if;
    foreach cell_key in array array['catalogHash','mappingHash'] loop
      if jsonb_typeof(payload->'base'->cell_key) is distinct from 'string' or
        length(payload->'base'->>cell_key) <> 64 or (payload->'base'->>cell_key) !~ '^[0-9a-f]{64}$' then
        raise exception using errcode = 'PT400', message = 'INVALID_REQUEST';
      end if;
    end loop;
    if jsonb_array_length(payload->'changes') not between 1 and 10000 then
      raise exception using errcode = 'PT400', message = 'INVALID_REQUEST';
    end if;
    for item in select value from jsonb_array_elements(payload->'changes') loop
      if not coalesce(language_private.exact_keys(item, array['id','field','value']),false) or
        jsonb_typeof(item->'id') is distinct from 'string' or
        (item->>'id') !~ '^(runtime|dynamic|resource)\.[0-9a-f]{64}$' or
        (item->>'id') ~ '[[:space:]]' or (item->>'field') not in ('translation','comment') or
        jsonb_typeof(item->'field') is distinct from 'string' or
        not coalesce(language_private.text_ok(item->'value', case when item->>'field' = 'comment' then 2000 else 32767 end,
          item->>'field' = 'comment'),false) then
        raise exception using errcode = 'PT400', message = 'INVALID_REQUEST';
      end if;
    end loop;
    if exists(select 1 from jsonb_array_elements(payload->'changes') as c
      group by c->>'id', c->>'field' having count(*) > 1) then
      raise exception using errcode = 'PT400', message = 'INVALID_REQUEST';
    end if;
    select jsonb_set(intent, '{changes}', jsonb_agg(c order by (c->>'id') collate "C", (c->>'field') collate "C"))
      into intent from jsonb_array_elements(payload->'changes') as c;
  end if;
  intent_hash := language_private.digest(intent);
  -- Serialize this administrator's writes, including fresh receipt/create-intent keys and quota checks.
  perform pg_advisory_xact_lock(hashtextextended('language-draft-actor:' || actor::text, 0));
  select r.* into receipt from language_private.receipts r where r.actor_id = actor and r.request_id = cmd.request_id;
  if found then
    if receipt.intent_hash <> intent_hash then
      raise exception using errcode = 'PT409', message = 'IDEMPOTENCY_CONFLICT';
    end if;
  else
    if (select count(*) from language_private.receipts r
      where r.actor_id = actor and r.created_at > clock_timestamp() - interval '1 minute') >= 60 then
      raise exception using errcode = 'PT429', message = 'RATE_LIMITED';
    end if;
    if op = 'create' then
      select ci.request_id into original_id from language_private.create_intents ci
        where ci.actor_id = actor and ci.intent_hash = cmd.intent_hash;
      if found then
        select r.* into receipt from language_private.receipts r where r.actor_id = actor and r.request_id = original_id;
        insert into language_private.receipts(actor_id,request_id,intent_hash,original_request_id,result)
          values(actor,request_id,intent_hash,original_id,receipt.result);
      end if;
    end if;
  end if;
  if receipt.request_id is not null then
    select d.* into draft from language_private.drafts d where d.id = (receipt.result->>'draftId')::uuid;
    select r.* into current_revision from language_private.revisions r where r.draft_id = draft.id and r.revision = draft.revision;
    return jsonb_build_object('requestId',request_id,'originalRequestId',receipt.original_request_id,
      'replayed',true,'result',receipt.result,'head',jsonb_build_object('revision',draft.revision,'state',current_revision.state));
  end if;

  if op = 'create' then
    select r.* into registry from language_private.registry r where r.locale = payload->'base'->>'locale' for share;
  else
    select d.* into draft from language_private.drafts d where d.id = draft_id;
    if not found then raise exception using errcode = 'PT404', message = 'DRAFT_NOT_FOUND'; end if;
    select r.* into registry from language_private.registry r
      join language_private.catalog_versions c on c.locale = r.locale where c.id = draft.catalog_id for share of r;
  end if;
  if registry.catalog_id is null then raise exception using errcode = 'PT409', message = 'STALE_CATALOG'; end if;
  select c.* into catalog from language_private.catalog_versions c
    where c.id = case when op = 'create' then registry.catalog_id else draft.catalog_id end for share;
  if op in ('create','edit') and (not registry.draft_enabled or registry.catalog_id <> catalog.id or
    catalog.locale <> payload->'base'->>'locale' or catalog.catalog_hash <> payload->'base'->>'catalogHash' or
    catalog.mapping_hash <> payload->'base'->>'mappingHash') then
    raise exception using errcode = 'PT409', message = 'STALE_CATALOG';
  end if;
  if op <> 'create' then
    select d.* into draft from language_private.drafts d where d.id = draft_id for update;
    if draft.revision <> expected_revision then
      raise exception using errcode = 'PT409', message = 'REVISION_CONFLICT';
    end if;
    select r.* into current_revision from language_private.revisions r where r.draft_id = cmd.draft_id and r.revision = draft.revision;
    next_revision := draft.revision + 1;
    if next_revision >= 9007199254740991 then raise exception using errcode = 'PT409', message = 'REVISION_LIMIT'; end if;
    new_cells := current_revision.cells;
    if current_revision.state = 'archived' or (op in ('edit','submit') and current_revision.state <> 'draft') or
      (op = 'approve' and current_revision.state <> 'submitted') or
      (op = 'reopen' and current_revision.state not in ('submitted','approved')) then
      raise exception using errcode = 'PT409', message = 'INVALID_TRANSITION';
    end if;
  end if;
  -- Review intake, complete rules and activation are deliberately absent from this candidate.
  if op in ('submit','approve','reopen') then
    raise exception using errcode = 'PT422', message = 'REVIEW_NOT_READY';
  end if;
  if op in ('create','edit') then
    for item in select value from jsonb_array_elements(intent->'changes') loop
      entry := catalog.entries->(item->>'id');
      if entry is null then raise exception using errcode = 'PT422', message = 'UNKNOWN_TEXT_ID'; end if;
      if item->>'field' = 'translation' and item->>'id' like 'runtime.%' and
        language_private.parameters(entry->>'source') <> language_private.parameters(item->>'value') then
        raise exception using errcode = 'PT422', message = 'PARAMETER_MISMATCH';
      end if;
      cell_key := (item->>'id') || ':' || (item->>'field');
      base_value := case when item->>'field' = 'comment' then '' else entry->>'translation' end;
      if base_value is null then raise exception using errcode = 'PT422', message = 'INVALID_CATALOG'; end if;
      if item->>'value' = base_value then new_cells := new_cells - cell_key;
      else new_cells := jsonb_set(new_cells,array[cell_key],item->'value'); end if;
    end loop;
    if new_cells = coalesce(current_revision.cells,'{}'::jsonb) then
      raise exception using errcode = 'PT422', message = 'NO_CHANGES';
    end if;
  else next_state := 'archived'; end if;
  if octet_length(new_cells::text) > 33554432 then
    raise exception using errcode = 'PT413', message = 'REQUEST_TOO_LARGE';
  end if;
  committed_at := clock_timestamp();
  snapshot_hash := language_private.digest(jsonb_build_object('catalog',catalog.catalog_hash,
    'mapping',catalog.mapping_hash,'locale',catalog.locale,'cells',new_cells));
  if op = 'create' then
    insert into language_private.drafts(catalog_id,created_by,revision,created_at)
      values(catalog.id,actor,1,committed_at) returning id into draft_id;
  end if;
  insert into language_private.revisions(draft_id,revision,state,cells,snapshot_hash,actor_id,reason,created_at)
    values(draft_id,next_revision,next_state,new_cells,snapshot_hash,actor,
      case when op = 'archive' then payload->>'reason' end,committed_at);
  if op <> 'create' then update language_private.drafts set revision = next_revision where id = draft_id; end if;
  insert into public.admin_actions(admin_id,action,target_type,target_id,metadata)
    values(actor,'language_draft.' || op,'language_draft',draft_id,jsonb_build_object(
      'revision',next_revision,'state',next_state,'snapshot_hash',snapshot_hash,
      'changed_cells',case when op in ('create','edit') then jsonb_array_length(intent->'changes') else 0 end))
    returning id into audit_id;
  result := jsonb_build_object('draftId',draft_id,'revision',next_revision,'state',next_state,
    'snapshotHash',snapshot_hash,'committedAt',committed_at,'auditId',audit_id,'operation',op,'intentHash',intent_hash);
  insert into language_private.receipts(actor_id,request_id,intent_hash,original_request_id,result,created_at)
    values(actor,request_id,intent_hash,request_id,result,committed_at);
  if op = 'create' then insert into language_private.create_intents(actor_id,intent_hash,request_id) values(actor,intent_hash,request_id); end if;
  return jsonb_build_object('requestId',request_id,'originalRequestId',request_id,'replayed',false,'result',result,
    'head',jsonb_build_object('revision',next_revision,'state',next_state));
exception
  when sqlstate 'PT400' or sqlstate 'PT401' or sqlstate 'PT403' or sqlstate 'PT404' or sqlstate 'PT409'
    or sqlstate 'PT413' or sqlstate 'PT422' or sqlstate 'PT429' then raise;
  when query_canceled or others then
    raise exception using errcode = 'PT503', message = 'DRAFT_UNAVAILABLE';
end;
$$;

alter table language_private.catalog_versions enable row level security;
alter table language_private.registry enable row level security;
alter table language_private.drafts enable row level security;
alter table language_private.revisions enable row level security;
alter table language_private.receipts enable row level security;
alter table language_private.create_intents enable row level security;
revoke all on all tables in schema language_private from public, anon, authenticated, service_role;
revoke all on all functions in schema language_private from public, anon, authenticated, service_role;
revoke all on function public.admin_language_draft_command(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.admin_language_draft_command(jsonb) to authenticated;


create index language_draft_list on language_private.drafts(created_at desc, id desc);

create function language_private.draft_summary(draft_id uuid, locale text, catalog_hash text, mapping_hash text,
  revision bigint, state text, snapshot_hash text, created_at timestamptz, updated_at timestamptz, enabled boolean) returns jsonb
language sql stable set search_path = pg_catalog as $$
  select jsonb_build_object('draftId', draft_id, 'base', jsonb_build_object('locale', locale,
    'catalogHash', catalog_hash, 'mappingHash', mapping_hash), 'revision', revision,
    'state', state, 'snapshotHash', snapshot_hash, 'createdAt', created_at,
    'updatedAt', updated_at, 'sourceCurrent', coalesce(enabled, false));
$$;
create function language_private.revision_summary(revision bigint, state text, snapshot_hash text,
  actor_id uuid, reason text, created_at timestamptz) returns jsonb
language sql stable set search_path = pg_catalog as $$
  select jsonb_build_object('revision', revision, 'state', state, 'snapshotHash', snapshot_hash,
    'actorId', actor_id, 'reason', reason, 'createdAt', created_at);
$$;

create function public.admin_language_draft_read(payload jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog
set statement_timeout = '10s' set lock_timeout = '3s' as $$
declare
  op text;
  page_limit integer;
  draft language_private.drafts%rowtype;
  cursor_draft language_private.drafts%rowtype;
  catalog record;
  selected language_private.revisions%rowtype;
  summary jsonb;
  items jsonb;
  more boolean;
  next_cursor jsonb := 'null'::jsonb;
  revision_number bigint;
  before_revision bigint;
  after_cell text;
  allowed text[] := array['format','operation','limit'];
begin
  perform language_private.require_admin();
  if jsonb_typeof(payload) is distinct from 'object' then
    raise exception using errcode='PT400', message='INVALID_REQUEST';
  end if;
  if octet_length(payload::text) > 8192 then raise exception using errcode='PT413', message='REQUEST_TOO_LARGE'; end if;
  op := payload->>'operation';
  if payload->>'format' is distinct from 'kurdlove.language-draft-read.v1' or
    jsonb_typeof(payload->'limit') is distinct from 'number' then
    raise exception using errcode='PT400', message='INVALID_REQUEST';
  end if;
  if (payload->>'limit')::numeric not between 1 and 50 or
    trunc((payload->>'limit')::numeric) <> (payload->>'limit')::numeric then
    raise exception using errcode='PT400', message='INVALID_REQUEST';
  end if;
  page_limit := (payload->>'limit')::numeric::integer;
  if op = 'list' then
    allowed := allowed || array['locale','state','after'];
    if not coalesce(language_private.text_ok(payload->'locale',64),false) or
      jsonb_typeof(payload->'state') is distinct from 'string' or
      (payload->>'state') not in ('all','draft','submitted','approved','archived') or
      (payload->'after' is distinct from 'null'::jsonb and not language_private.uuid_ok(payload->'after')) then
      raise exception using errcode='PT400', message='INVALID_REQUEST';
    end if;
  elsif op in ('read','history') then
    allowed := allowed || array['draftId'];
    if not language_private.uuid_ok(payload->'draftId') then raise exception using errcode='PT400', message='INVALID_REQUEST'; end if;
    if op = 'read' then
      allowed := allowed || array['revision','after'];
      if payload->'after' is distinct from 'null'::jsonb then
        after_cell := payload->>'after';
        if jsonb_typeof(payload->'after') is distinct from 'string' or
          after_cell !~ '^(runtime|dynamic|resource)\.[0-9a-f]{64}:(translation|comment)$' or
          after_cell ~ '[[:space:]]' or payload->'revision' = 'null'::jsonb then
          raise exception using errcode='PT400', message='INVALID_REQUEST';
        end if;
      end if;
    else allowed := allowed || array['before']; end if;
    if (case when op='read' then payload->'revision' else payload->'before' end) is distinct from 'null'::jsonb then
      if jsonb_typeof(case when op='read' then payload->'revision' else payload->'before' end) is distinct from 'number' then
        raise exception using errcode='PT400', message='INVALID_REQUEST';
      end if;
      if (case when op='read' then payload->>'revision' else payload->>'before' end)::numeric < 1 or
        (case when op='read' then payload->>'revision' else payload->>'before' end)::numeric >= 9007199254740991 or
        trunc((case when op='read' then payload->>'revision' else payload->>'before' end)::numeric) <>
          (case when op='read' then payload->>'revision' else payload->>'before' end)::numeric then
        raise exception using errcode='PT400', message='INVALID_REQUEST';
      end if;
      if op='read' then revision_number := (payload->>'revision')::numeric::bigint;
      else before_revision := (payload->>'before')::numeric::bigint; end if;
    end if;
  else raise exception using errcode='PT400', message='INVALID_REQUEST'; end if;
  if not coalesce(language_private.exact_keys(payload,allowed),false) then
    raise exception using errcode='PT400', message='INVALID_REQUEST';
  end if;

  if op = 'list' then
    if payload->'after' <> 'null'::jsonb then
      select d.* into cursor_draft from language_private.drafts d
        join language_private.catalog_versions c on c.id=d.catalog_id
        where d.id=(payload->>'after')::uuid and c.locale=payload->>'locale';
      if not found then raise exception using errcode='PT400', message='INVALID_CURSOR'; end if;
    end if;
    -- Project before materialization: whole-row arguments would detoast catalogs and cells into the page.
    -- A single statement sees a consistent head/revision pair. The cursor uses immutable creation order.
    with page as materialized (
      select language_private.draft_summary(d.id,c.locale,c.catalog_hash,c.mapping_hash,d.revision,
        r.state,r.snapshot_hash,d.created_at,r.created_at,coalesce(g.draft_enabled and g.catalog_id=c.id,false)) as item,
        row_number() over(order by d.created_at desc,d.id desc) as n
      from language_private.drafts d
      join language_private.catalog_versions c on c.id=d.catalog_id
      join language_private.revisions r on r.draft_id=d.id and r.revision=d.revision
      left join language_private.registry g on g.locale=c.locale
      where c.locale=payload->>'locale' and (payload->>'state'='all' or r.state=payload->>'state')
        and (cursor_draft.id is null or (d.created_at,d.id)<(cursor_draft.created_at,cursor_draft.id))
      order by d.created_at desc,d.id desc limit page_limit+1
    ) select coalesce(jsonb_agg(item order by n)
      filter(where n<=page_limit),'[]'::jsonb), count(*)>page_limit into items,more from page;
    if more then next_cursor := items->(page_limit-1)->'draftId'; end if;
    return jsonb_build_object('format','kurdlove.language-draft-read.v1','operation',op,'items',items,'next',next_cursor);
  end if;

  -- Keep the head stable through this call. Subsequent cell pages explicitly pin their immutable revision.
  select d.* into draft from language_private.drafts d where d.id=(payload->>'draftId')::uuid for share;
  if not found then raise exception using errcode='PT404', message='DRAFT_NOT_FOUND'; end if;
  select c.id,c.locale,c.catalog_hash,c.mapping_hash into catalog from language_private.catalog_versions c where c.id=draft.catalog_id;
  select language_private.draft_summary(draft.id,catalog.locale,catalog.catalog_hash,catalog.mapping_hash,draft.revision,
    r.state,r.snapshot_hash,draft.created_at,r.created_at,coalesce(g.draft_enabled and g.catalog_id=catalog.id,false))
    into summary from language_private.revisions r left join language_private.registry g on g.locale=catalog.locale
    where r.draft_id=draft.id and r.revision=draft.revision;
  if op='history' then
    if before_revision is not null and not exists(select 1 from language_private.revisions r
      where r.draft_id=draft.id and r.revision=before_revision) then
      raise exception using errcode='PT400', message='INVALID_CURSOR';
    end if;
    with page as materialized (
      select language_private.revision_summary(r.revision,r.state,r.snapshot_hash,r.actor_id,r.reason,r.created_at) as item,
        row_number() over(order by r.revision desc) as n from language_private.revisions r
      where r.draft_id=draft.id and r.revision<=draft.revision and (before_revision is null or r.revision<before_revision)
      order by r.revision desc limit page_limit+1
    ) select coalesce(jsonb_agg(item order by n)
      filter(where n<=page_limit),'[]'::jsonb),count(*)>page_limit into items,more from page;
    if more then next_cursor := items->(page_limit-1)->'revision'; end if;
    return jsonb_build_object('format','kurdlove.language-draft-read.v1','operation',op,'draft',summary,'items',items,'next',next_cursor);
  end if;
  select r.* into selected from language_private.revisions r
    where r.draft_id=draft.id and r.revision=coalesce(revision_number,draft.revision);
  if not found then raise exception using errcode='PT404', message='REVISION_NOT_FOUND'; end if;
  if after_cell is not null and not selected.cells ? after_cell then
    raise exception using errcode='PT400', message='INVALID_CURSOR';
  end if;
  with page as materialized (
    select key,value,row_number() over(order by key collate "C") as n from jsonb_each(selected.cells)
    where after_cell is null or key collate "C">after_cell collate "C" order by key collate "C" limit page_limit+1
  ) select coalesce(jsonb_agg(jsonb_build_object('id',split_part(key,':',1),'field',split_part(key,':',2),'value',value)
    order by n) filter(where n<=page_limit),'[]'::jsonb),count(*)>page_limit into items,more from page;
  if more then next_cursor := to_jsonb((items->(page_limit-1)->>'id') || ':' || (items->(page_limit-1)->>'field')); end if;
  return jsonb_build_object('format','kurdlove.language-draft-read.v1','operation',op,'draft',summary,
    'revision',language_private.revision_summary(selected.revision,selected.state,selected.snapshot_hash,
      selected.actor_id,selected.reason,selected.created_at),'items',items,'next',next_cursor);
exception
  when sqlstate 'PT400' or sqlstate 'PT401' or sqlstate 'PT403' or sqlstate 'PT404' or sqlstate 'PT413' then raise;
  when query_canceled or others then raise exception using errcode='PT503',message='DRAFT_UNAVAILABLE';
end;
$$;
revoke all on function language_private.draft_summary(uuid,text,text,text,bigint,text,text,timestamptz,timestamptz,boolean) from public,anon,authenticated,service_role;
revoke all on function language_private.revision_summary(bigint,text,text,uuid,text,timestamptz) from public,anon,authenticated,service_role;
revoke all on function public.admin_language_draft_read(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.admin_language_draft_read(jsonb) to authenticated;
-- Transaction body only. No deletion, data rewrite or cancellation of in-flight requests.
revoke all on function public.admin_language_draft_command(jsonb) from public, anon, authenticated, service_role;
revoke all on function public.admin_language_draft_read(jsonb) from public, anon, authenticated, service_role;
notify pgrst, 'reload schema';

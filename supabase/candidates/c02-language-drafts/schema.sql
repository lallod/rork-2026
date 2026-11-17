-- Inactive C02 candidate. Not in migrations; do not deploy without targeted acceptance.
begin;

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
  review_evidence jsonb check (review_evidence is null or
    (jsonb_typeof(review_evidence) = 'object' and octet_length(review_evidence::text) <= 8192)),
  created_at timestamptz not null default clock_timestamp(),
  check (state <> 'approved' or review_evidence is not null),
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
  select case when not coalesce(language_private.text_ok(to_jsonb(value), 32767, true), false) or
    regexp_replace(value, '(\{\{[A-Za-z0-9_]+\}\}|\{[A-Za-z0-9_]+\})', '', 'g') ~ '[{}]'
    then null else
      (select coalesce(array_agg(matches[1] order by matches[1] collate "C"), '{}'::text[])
       from regexp_matches(value, '(\{\{[A-Za-z0-9_]+\}\}|\{[A-Za-z0-9_]+\})', 'g') as matches)
    end;
$$;

create function language_private.require_admin() returns uuid
language plpgsql security definer set search_path = pg_catalog as $$
declare actor uuid := auth.uid();
begin
  if actor is null then raise exception using errcode = 'PT401', message = 'UNAUTHORIZED'; end if;
  if (auth.jwt()->>'role') is distinct from 'authenticated' then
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
  review jsonb;
  review_evidence jsonb;
  reviewed_at timestamptz;
  translation_count integer := 0;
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
  elsif op in ('edit','submit','record-review','approve','reopen','archive') then
    allowed := allowed || array['draftId','expectedRevision'];
    if op = 'edit' then allowed := allowed || array['base','changes'];
    elsif op = 'record-review' then allowed := allowed || array['snapshotHash','review'];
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
  if op = 'record-review' then
    review := payload->'review';
    if not coalesce(language_private.exact_keys(review,array['kind','reviewer','evidenceHash','reviewedAt','confirmations']),false)
      or jsonb_typeof(review->'kind') is distinct from 'string' or review->>'kind' not in ('self-review','external-review')
      or not coalesce(language_private.text_ok(review->'reviewer',200),false)
      or not coalesce(language_private.exact_keys(review->'confirmations',array['linguistic','context','critical']),false)
      or review->'confirmations' is distinct from '{"linguistic":true,"context":true,"critical":true}'::jsonb then
      raise exception using errcode='PT400',message='INVALID_REQUEST';
    end if;
    foreach cell_key in array array['snapshotHash','evidenceHash'] loop
      item := case when cell_key='snapshotHash' then payload->cell_key else review->cell_key end;
      if jsonb_typeof(item) is distinct from 'string' or length(item #>> '{}') <> 64 or
        (item #>> '{}') !~ '^[0-9a-f]{64}$' then
        raise exception using errcode='PT400',message='INVALID_REQUEST';
      end if;
    end loop;
    if jsonb_typeof(review->'reviewedAt') is distinct from 'string' or length(review->>'reviewedAt') <> 24 or
      (review->>'reviewedAt') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$' then
      raise exception using errcode='PT400',message='INVALID_REQUEST';
    end if;
    begin
      reviewed_at := (review->>'reviewedAt')::timestamptz;
      if to_char(reviewed_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') <> review->>'reviewedAt' then
        raise exception using errcode='PT400',message='INVALID_REQUEST';
      end if;
    exception when others then raise exception using errcode='PT400',message='INVALID_REQUEST'; end;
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
      (op in ('record-review','approve') and current_revision.state <> 'submitted') or
      (op = 'reopen' and current_revision.state not in ('submitted','approved')) then
      raise exception using errcode = 'PT409', message = 'INVALID_TRANSITION';
    end if;
  end if;
  -- Only explicitly mapped runtime changes are eligible. Current source bundles stay reviewReady=false.
  if op in ('submit','record-review','approve') then
    if not registry.draft_enabled or registry.catalog_id <> catalog.id then
      raise exception using errcode='PT409',message='STALE_CATALOG';
    end if;
    for cell_key,item in select key,value from jsonb_each(new_cells) loop
      if split_part(cell_key,':',2) <> 'translation' then continue; end if;
      translation_count := translation_count + 1;
      entry := catalog.entries->split_part(cell_key,':',1);
      if split_part(cell_key,':',1) not like 'runtime.%' or entry is null or
        entry->'reviewReady' is distinct from 'true'::jsonb or entry->'reviewOnly' is distinct from 'false'::jsonb or
        jsonb_typeof(entry->'reviewClass') is distinct from 'string' or
        entry->>'reviewClass' not in ('general','auth','safety','legal','billing','deletion') then
        raise exception using errcode='PT422',message='REVIEW_NOT_READY';
      end if;
      if language_private.parameters(entry->>'source') is null or
        language_private.parameters(entry->>'source') is distinct from language_private.parameters(item #>> '{}') then
        raise exception using errcode='PT422',message='REVIEW_NOT_READY';
      end if;
    end loop;
    if translation_count = 0 then raise exception using errcode='PT422',message='REVIEW_NOT_READY'; end if;
    if op = 'record-review' then
      if payload->>'snapshotHash' is distinct from current_revision.snapshot_hash then
        raise exception using errcode='PT409',message='REVIEW_SNAPSHOT_CONFLICT';
      end if;
      if reviewed_at < date_trunc('milliseconds',current_revision.created_at) or
        reviewed_at > clock_timestamp() + interval '5 minutes' then
        raise exception using errcode='PT422',message='REVIEW_EVIDENCE_INVALID';
      end if;
      review_evidence := jsonb_build_object('id',gen_random_uuid(),'reviewedRevision',draft.revision,
        'recordedRevision',next_revision,'snapshotHash',current_revision.snapshot_hash,'recordedBy',actor,
        'review',review);
    elsif op = 'approve' then
      review_evidence := current_revision.review_evidence;
      if review_evidence is null or review_evidence->>'id' is distinct from payload->>'reviewEvidenceId' or
        review_evidence->>'snapshotHash' is distinct from current_revision.snapshot_hash or
        (review_evidence->>'recordedRevision')::bigint <> draft.revision then
        raise exception using errcode='PT422',message='REVIEW_EVIDENCE_INVALID';
      end if;
    end if;
  end if;
  if op in ('create','edit') then
    for item in select value from jsonb_array_elements(intent->'changes') loop
      entry := catalog.entries->(item->>'id');
      if entry is null then raise exception using errcode = 'PT422', message = 'UNKNOWN_TEXT_ID'; end if;
      if item->>'field' = 'translation' and item->>'id' like 'runtime.%' then
        if language_private.parameters(entry->>'source') is null then
          raise exception using errcode = 'PT422', message = 'INVALID_CATALOG';
        end if;
        if language_private.parameters(entry->>'source') is distinct from language_private.parameters(item->>'value') then
          raise exception using errcode = 'PT422', message = 'PARAMETER_MISMATCH';
        end if;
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
  else
    next_state := case when op in ('submit','record-review') then 'submitted'
      when op='approve' then 'approved' when op='reopen' then 'draft' else 'archived' end;
  end if;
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
  insert into language_private.revisions(draft_id,revision,state,cells,snapshot_hash,actor_id,reason,review_evidence,created_at)
    values(draft_id,next_revision,next_state,new_cells,snapshot_hash,actor,
      case when op in ('reopen','archive') then payload->>'reason' end,review_evidence,committed_at);
  if op <> 'create' then update language_private.drafts set revision = next_revision where id = draft_id; end if;
  insert into public.admin_actions(admin_id,action,target_type,target_id,metadata)
    values(actor,'language_draft.' || op,'language_draft',draft_id,jsonb_build_object(
      'revision',next_revision,'state',next_state,'snapshot_hash',snapshot_hash,
      'changed_cells',case when op in ('create','edit') then jsonb_array_length(intent->'changes') else 0 end,
      'review_evidence_id',review_evidence->>'id'))
    returning id into audit_id;
  result := jsonb_build_object('draftId',draft_id,'revision',next_revision,'state',next_state,
    'snapshotHash',snapshot_hash,'committedAt',committed_at,'auditId',audit_id,'operation',op,'intentHash',intent_hash);
  if review_evidence is not null then result := result || jsonb_build_object('reviewEvidenceId',review_evidence->>'id'); end if;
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

commit;

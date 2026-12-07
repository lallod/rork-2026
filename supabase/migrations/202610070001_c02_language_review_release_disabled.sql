-- Inactive C02 upgrade body. Requires a separately approved, explicit staging transaction.
do $$ begin
 if current_database()<>'postgres' or current_user<>'postgres' or current_setting('transaction_read_only')<>'off'
   or current_setting('kurdlove.c02.target_ref',true) is distinct from 'jajzwkfwuoxkvisvznet' then
   raise exception 'C02_APPROVED_STAGING_TRANSACTION_REQUIRED'; end if;
 if to_regnamespace('language_private') is null then raise exception 'C02_BASELINE_REQUIRED'; end if;
 if to_regnamespace('language_release_private') is not null or exists(select 1 from pg_roles where rolname='language_release_executor') then
   raise exception 'C02_DELIVERY_ALREADY_PRESENT'; end if;
end $$;
set local search_path=pg_catalog,public;
set local lock_timeout='3s';
set local statement_timeout='12s';
lock table language_private.catalog_versions,language_private.registry,language_private.drafts,
 language_private.revisions,language_private.receipts,language_private.create_intents in access exclusive mode;
do $$ declare actual jsonb; begin
 select value into actual from (select jsonb_build_object(
 'schema', (select jsonb_build_object('owner',pg_get_userbyid(nspowner),'acl',nspacl::text)
   from pg_namespace where nspname='language_private'),
 'functions', (select jsonb_agg(jsonb_build_object('name',n.nspname||'.'||p.proname,
   'definition',replace(pg_get_functiondef(p.oid),E'\r',''),'owner',pg_get_userbyid(p.proowner),
   'acl',p.proacl::text) order by n.nspname,p.proname,pg_get_function_identity_arguments(p.oid))
   from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='language_private'
   or (n.nspname='public' and p.proname in ('admin_language_draft_command','admin_language_draft_read'))),
 'relations', (select jsonb_agg(jsonb_build_object('name',c.relname,'kind',c.relkind,
   'owner',pg_get_userbyid(c.relowner),'acl',c.relacl::text,'rls',c.relrowsecurity,'forceRls',c.relforcerowsecurity,
   'persistence',c.relpersistence,'options',c.reloptions,
   'columns',(select jsonb_agg(jsonb_build_object('name',a.attname,'type',format_type(a.atttypid,a.atttypmod),
     'notNull',a.attnotnull,'dropped',a.attisdropped,'identity',a.attidentity,'generated',a.attgenerated,
     'acl',a.attacl::text,'default',pg_get_expr(d.adbin,d.adrelid)) order by a.attnum)
     from pg_attribute a left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
     where a.attrelid=c.oid and a.attnum>0),
   'constraints',(select jsonb_agg(jsonb_build_object('name',x.conname,'definition',pg_get_constraintdef(x.oid),
     'validated',x.convalidated,'enforced',coalesce((to_jsonb(x)->>'conenforced')::boolean,true)) order by x.conname)
     from pg_constraint x where x.conrelid=c.oid and not (
       x.contype='n' and x.convalidated and coalesce((to_jsonb(x)->>'conenforced')::boolean,true)
       and x.conislocal and x.coninhcount=0 and not x.connoinherit and x.conparentid=0
       and not x.condeferrable and not x.condeferred and cardinality(x.conkey)=1
       and exists(select 1 from pg_attribute a where a.attrelid=c.oid and a.attnum=x.conkey[1] and a.attnotnull and not a.attisdropped))),
   'index',case when c.relkind='i' then pg_get_indexdef(c.oid) else null end,
   'triggers',(select jsonb_agg(jsonb_build_object('name',t.tgname,'enabled',t.tgenabled,
     'definition',pg_get_triggerdef(t.oid)) order by t.tgname) from pg_trigger t where t.tgrelid=c.oid and not t.tgisinternal),
   'policies',(select count(*) from pg_policy p where p.polrelid=c.oid)) order by c.relname)
   from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='language_private')
) as value) state;
 if actual is distinct from '{"schema":{"acl":"{postgres=UC/postgres}","owner":"postgres"},"functions":[{"acl":"{postgres=X/postgres}","name":"language_private.digest","owner":"postgres","definition":"CREATE OR REPLACE FUNCTION language_private.digest(value jsonb)\n RETURNS text\n LANGUAGE sql\n IMMUTABLE STRICT\n SET search_path TO ''pg_catalog''\nAS $function$\n  select encode(sha256(convert_to(value::text, ''UTF8'')), ''hex'');\n$function$\n"},{"acl":"{postgres=X/postgres}","name":"language_private.draft_summary","owner":"postgres","definition":"CREATE OR REPLACE FUNCTION language_private.draft_summary(draft_id uuid, locale text, catalog_hash text, mapping_hash text, revision bigint, state text, snapshot_hash text, created_at timestamp with time zone, updated_at timestamp with time zone, enabled boolean)\n RETURNS jsonb\n LANGUAGE sql\n STABLE\n SET search_path TO ''pg_catalog''\nAS $function$\n  select jsonb_build_object(''draftId'', draft_id, ''base'', jsonb_build_object(''locale'', locale,\n    ''catalogHash'', catalog_hash, ''mappingHash'', mapping_hash), ''revision'', revision,\n    ''state'', state, ''snapshotHash'', snapshot_hash, ''createdAt'', created_at,\n    ''updatedAt'', updated_at, ''sourceCurrent'', coalesce(enabled, false));\n$function$\n"},{"acl":"{postgres=X/postgres}","name":"language_private.exact_keys","owner":"postgres","definition":"CREATE OR REPLACE FUNCTION language_private.exact_keys(value jsonb, keys text[])\n RETURNS boolean\n LANGUAGE sql\n IMMUTABLE\n SET search_path TO ''pg_catalog''\nAS $function$\n  select case when jsonb_typeof(value) = ''object'' then\n    (select array_agg(key order by key collate \"C\") from jsonb_object_keys(value) as key) =\n    (select array_agg(key order by key collate \"C\") from unnest(keys) as key)\n    else false end;\n$function$\n"},{"acl":"{postgres=X/postgres}","name":"language_private.immutable_row","owner":"postgres","definition":"CREATE OR REPLACE FUNCTION language_private.immutable_row()\n RETURNS trigger\n LANGUAGE plpgsql\n SET search_path TO ''pg_catalog''\nAS $function$\nbegin\n  raise exception using errcode = ''PT403'', message = ''IMMUTABLE_HISTORY'';\nend;\n$function$\n"},{"acl":"{postgres=X/postgres}","name":"language_private.parameters","owner":"postgres","definition":"CREATE OR REPLACE FUNCTION language_private.parameters(value text)\n RETURNS text[]\n LANGUAGE sql\n IMMUTABLE\n SET search_path TO ''pg_catalog''\nAS $function$\n  select coalesce(array_agg(matches[1] order by matches[1] collate \"C\"), ''{}''::text[])\n  from regexp_matches(value, ''(\\{\\{?[A-Za-z0-9_]+\\}?\\})'', ''g'') as matches;\n$function$\n"},{"acl":"{postgres=X/postgres}","name":"language_private.require_admin","owner":"postgres","definition":"CREATE OR REPLACE FUNCTION language_private.require_admin()\n RETURNS uuid\n LANGUAGE plpgsql\n SECURITY DEFINER\n SET search_path TO ''pg_catalog''\nAS $function$\ndeclare actor uuid := auth.uid();\nbegin\n  if actor is null then raise exception using errcode = ''PT401'', message = ''UNAUTHORIZED''; end if;\n  if (auth.jwt()->>''role'') is distinct from ''authenticated'' then\n    raise exception using errcode = ''PT403'', message = ''FORBIDDEN'';\n  end if;\n  perform 1 from public.profiles p where p.user_id = actor and p.role::text = ''super_admin''\n    and p.status::text = ''active'' and p.deleted_at is null and p.is_synthetic_user is not true for share;\n  if not found then raise exception using errcode = ''PT403'', message = ''FORBIDDEN''; end if;\n  return actor;\nend;\n$function$\n"},{"acl":"{postgres=X/postgres}","name":"language_private.revision_summary","owner":"postgres","definition":"CREATE OR REPLACE FUNCTION language_private.revision_summary(revision bigint, state text, snapshot_hash text, actor_id uuid, reason text, created_at timestamp with time zone)\n RETURNS jsonb\n LANGUAGE sql\n STABLE\n SET search_path TO ''pg_catalog''\nAS $function$\n  select jsonb_build_object(''revision'', revision, ''state'', state, ''snapshotHash'', snapshot_hash,\n    ''actorId'', actor_id, ''reason'', reason, ''createdAt'', created_at);\n$function$\n"},{"acl":"{postgres=X/postgres}","name":"language_private.text_ok","owner":"postgres","definition":"CREATE OR REPLACE FUNCTION language_private.text_ok(value jsonb, max_units integer, allow_empty boolean DEFAULT false)\n RETURNS boolean\n LANGUAGE sql\n IMMUTABLE\n SET search_path TO ''pg_catalog''\nAS $function$\n  select case when jsonb_typeof(value) = ''string'' then\n    not ((value #>> ''{}'') ~ U&''[\\0001-\\0008\\000B\\000C\\000E-\\001F\\FFFE\\FFFF]'')\n    and (select coalesce(sum(case when ascii(ch) > 65535 then 2 else 1 end), 0)\n      from regexp_split_to_table(value #>> ''{}'', '''') as ch) <= max_units\n    and (allow_empty or regexp_replace(value #>> ''{}'',\n      U&''[\\0009\\000A\\000D\\0020\\00A0\\1680\\2000-\\200A\\2028\\2029\\202F\\205F\\3000\\FEFF]'', '''', ''g'') <> '''')\n    else false end;\n$function$\n"},{"acl":"{postgres=X/postgres}","name":"language_private.uuid_ok","owner":"postgres","definition":"CREATE OR REPLACE FUNCTION language_private.uuid_ok(value jsonb)\n RETURNS boolean\n LANGUAGE sql\n IMMUTABLE\n SET search_path TO ''pg_catalog''\nAS $function$\n  select coalesce(jsonb_typeof(value) = ''string'' and length(value #>> ''{}'') = 36\n    and (value #>> ''{}'') ~ ''^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'', false);\n$function$\n"},{"acl":"{postgres=X/postgres}","name":"public.admin_language_draft_command","owner":"postgres","definition":"CREATE OR REPLACE FUNCTION public.admin_language_draft_command(payload jsonb)\n RETURNS jsonb\n LANGUAGE plpgsql\n SECURITY DEFINER\n SET search_path TO ''pg_catalog''\n SET statement_timeout TO ''10s''\n SET lock_timeout TO ''3s''\nAS $function$\n<<cmd>>\ndeclare\n  actor uuid;\n  request_id uuid;\n  op text;\n  intent jsonb;\n  intent_hash text;\n  draft_id uuid;\n  expected_revision bigint;\n  current_revision language_private.revisions%rowtype;\n  draft language_private.drafts%rowtype;\n  catalog language_private.catalog_versions%rowtype;\n  registry language_private.registry%rowtype;\n  receipt language_private.receipts%rowtype;\n  original_id uuid;\n  item jsonb;\n  entry jsonb;\n  cell_key text;\n  base_value text;\n  new_cells jsonb := ''{}''::jsonb;\n  next_state text := ''draft'';\n  next_revision bigint := 1;\n  audit_id uuid;\n  snapshot_hash text;\n  committed_at timestamptz;\n  result jsonb;\n  allowed text[] := array[''format'',''requestId'',''operation''];\nbegin\n  actor := language_private.require_admin();\n  if jsonb_typeof(payload) is distinct from ''object'' then\n    raise exception using errcode = ''PT400'', message = ''INVALID_REQUEST'';\n  end if;\n  if octet_length(payload::text) > 4194304 then\n    raise exception using errcode = ''PT413'', message = ''REQUEST_TOO_LARGE'';\n  end if;\n  op := payload->>''operation'';\n  if payload->>''format'' is distinct from ''kurdlove.language-draft.v1'' or\n    not language_private.uuid_ok(payload->''requestId'') then\n    raise exception using errcode = ''PT400'', message = ''INVALID_REQUEST'';\n  end if;\n  request_id := (payload->>''requestId'')::uuid;\n  if op = ''create'' then allowed := allowed || array[''base'',''changes''];\n  elsif op in (''edit'',''submit'',''approve'',''reopen'',''archive'') then\n    allowed := allowed || array[''draftId'',''expectedRevision''];\n    if op = ''edit'' then allowed := allowed || array[''base'',''changes''];\n    elsif op = ''approve'' then allowed := allowed || array[''reviewEvidenceId''];\n    elsif op in (''reopen'',''archive'') then allowed := allowed || array[''reason'']; end if;\n    if not language_private.uuid_ok(payload->''draftId'') or\n      jsonb_typeof(payload->''expectedRevision'') is distinct from ''number'' then\n      raise exception using errcode = ''PT400'', message = ''INVALID_REQUEST'';\n    end if;\n    if (payload->>''expectedRevision'')::numeric < 1 or (payload->>''expectedRevision'')::numeric >= 9007199254740991\n      or trunc((payload->>''expectedRevision'')::numeric) <> (payload->>''expectedRevision'')::numeric then\n      raise exception using errcode = ''PT400'', message = ''INVALID_REQUEST'';\n    end if;\n    draft_id := (payload->>''draftId'')::uuid;\n    expected_revision := (payload->>''expectedRevision'')::numeric::bigint;\n  else raise exception using errcode = ''PT400'', message = ''INVALID_REQUEST''; end if;\n  if not coalesce(language_private.exact_keys(payload, allowed), false) then\n    raise exception using errcode = ''PT400'', message = ''INVALID_REQUEST'';\n  end if;\n  if op in (''reopen'',''archive'') and not coalesce(language_private.text_ok(payload->''reason'',1000),false) then\n    raise exception using errcode = ''PT400'', message = ''INVALID_REQUEST'';\n  end if;\n  if op = ''approve'' and not language_private.uuid_ok(payload->''reviewEvidenceId'') then\n    raise exception using errcode = ''PT400'', message = ''INVALID_REQUEST'';\n  end if;\n  intent := payload - ''requestId'';\n  if op <> ''create'' then intent := jsonb_set(intent, ''{expectedRevision}'', to_jsonb(expected_revision)); end if;\n  if op in (''create'',''edit'') then\n    if not coalesce(language_private.exact_keys(payload->''base'', array[''locale'',''catalogHash'',''mappingHash'']),false)\n      or not coalesce(language_private.text_ok(payload->''base''->''locale'',64),false)\n      or jsonb_typeof(payload->''changes'') is distinct from ''array'' then\n      raise exception using errcode = ''PT400'', message = ''INVALID_REQUEST'';\n    end if;\n    foreach cell_key in array array[''catalogHash'',''mappingHash''] loop\n      if jsonb_typeof(payload->''base''->cell_key) is distinct from ''string'' or\n        length(payload->''base''->>cell_key) <> 64 or (payload->''base''->>cell_key) !~ ''^[0-9a-f]{64}$'' then\n        raise exception using errcode = ''PT400'', message = ''INVALID_REQUEST'';\n      end if;\n    end loop;\n    if jsonb_array_length(payload->''changes'') not between 1 and 10000 then\n      raise exception using errcode = ''PT400'', message = ''INVALID_REQUEST'';\n    end if;\n    for item in select value from jsonb_array_elements(payload->''changes'') loop\n      if not coalesce(language_private.exact_keys(item, array[''id'',''field'',''value'']),false) or\n        jsonb_typeof(item->''id'') is distinct from ''string'' or\n        (item->>''id'') !~ ''^(runtime|dynamic|resource)\\.[0-9a-f]{64}$'' or\n        (item->>''id'') ~ ''[[:space:]]'' or (item->>''field'') not in (''translation'',''comment'') or\n        jsonb_typeof(item->''field'') is distinct from ''string'' or\n        not coalesce(language_private.text_ok(item->''value'', case when item->>''field'' = ''comment'' then 2000 else 32767 end,\n          item->>''field'' = ''comment''),false) then\n        raise exception using errcode = ''PT400'', message = ''INVALID_REQUEST'';\n      end if;\n    end loop;\n    if exists(select 1 from jsonb_array_elements(payload->''changes'') as c\n      group by c->>''id'', c->>''field'' having count(*) > 1) then\n      raise exception using errcode = ''PT400'', message = ''INVALID_REQUEST'';\n    end if;\n    select jsonb_set(intent, ''{changes}'', jsonb_agg(c order by (c->>''id'') collate \"C\", (c->>''field'') collate \"C\"))\n      into intent from jsonb_array_elements(payload->''changes'') as c;\n  end if;\n  intent_hash := language_private.digest(intent);\n  -- Serialize this administrator''s writes, including fresh receipt/create-intent keys and quota checks.\n  perform pg_advisory_xact_lock(hashtextextended(''language-draft-actor:'' || actor::text, 0));\n  select r.* into receipt from language_private.receipts r where r.actor_id = actor and r.request_id = cmd.request_id;\n  if found then\n    if receipt.intent_hash <> intent_hash then\n      raise exception using errcode = ''PT409'', message = ''IDEMPOTENCY_CONFLICT'';\n    end if;\n  else\n    if (select count(*) from language_private.receipts r\n      where r.actor_id = actor and r.created_at > clock_timestamp() - interval ''1 minute'') >= 60 then\n      raise exception using errcode = ''PT429'', message = ''RATE_LIMITED'';\n    end if;\n    if op = ''create'' then\n      select ci.request_id into original_id from language_private.create_intents ci\n        where ci.actor_id = actor and ci.intent_hash = cmd.intent_hash;\n      if found then\n        select r.* into receipt from language_private.receipts r where r.actor_id = actor and r.request_id = original_id;\n        insert into language_private.receipts(actor_id,request_id,intent_hash,original_request_id,result)\n          values(actor,request_id,intent_hash,original_id,receipt.result);\n      end if;\n    end if;\n  end if;\n  if receipt.request_id is not null then\n    select d.* into draft from language_private.drafts d where d.id = (receipt.result->>''draftId'')::uuid;\n    select r.* into current_revision from language_private.revisions r where r.draft_id = draft.id and r.revision = draft.revision;\n    return jsonb_build_object(''requestId'',request_id,''originalRequestId'',receipt.original_request_id,\n      ''replayed'',true,''result'',receipt.result,''head'',jsonb_build_object(''revision'',draft.revision,''state'',current_revision.state));\n  end if;\n\n  if op = ''create'' then\n    select r.* into registry from language_private.registry r where r.locale = payload->''base''->>''locale'' for share;\n  else\n    select d.* into draft from language_private.drafts d where d.id = draft_id;\n    if not found then raise exception using errcode = ''PT404'', message = ''DRAFT_NOT_FOUND''; end if;\n    select r.* into registry from language_private.registry r\n      join language_private.catalog_versions c on c.locale = r.locale where c.id = draft.catalog_id for share of r;\n  end if;\n  if registry.catalog_id is null then raise exception using errcode = ''PT409'', message = ''STALE_CATALOG''; end if;\n  select c.* into catalog from language_private.catalog_versions c\n    where c.id = case when op = ''create'' then registry.catalog_id else draft.catalog_id end for share;\n  if op in (''create'',''edit'') and (not registry.draft_enabled or registry.catalog_id <> catalog.id or\n    catalog.locale <> payload->''base''->>''locale'' or catalog.catalog_hash <> payload->''base''->>''catalogHash'' or\n    catalog.mapping_hash <> payload->''base''->>''mappingHash'') then\n    raise exception using errcode = ''PT409'', message = ''STALE_CATALOG'';\n  end if;\n  if op <> ''create'' then\n    select d.* into draft from language_private.drafts d where d.id = draft_id for update;\n    if draft.revision <> expected_revision then\n      raise exception using errcode = ''PT409'', message = ''REVISION_CONFLICT'';\n    end if;\n    select r.* into current_revision from language_private.revisions r where r.draft_id = cmd.draft_id and r.revision = draft.revision;\n    next_revision := draft.revision + 1;\n    if next_revision >= 9007199254740991 then raise exception using errcode = ''PT409'', message = ''REVISION_LIMIT''; end if;\n    new_cells := current_revision.cells;\n    if current_revision.state = ''archived'' or (op in (''edit'',''submit'') and current_revision.state <> ''draft'') or\n      (op = ''approve'' and current_revision.state <> ''submitted'') or\n      (op = ''reopen'' and current_revision.state not in (''submitted'',''approved'')) then\n      raise exception using errcode = ''PT409'', message = ''INVALID_TRANSITION'';\n    end if;\n  end if;\n  -- Review intake, complete rules and activation are deliberately absent from this candidate.\n  if op in (''submit'',''approve'',''reopen'') then\n    raise exception using errcode = ''PT422'', message = ''REVIEW_NOT_READY'';\n  end if;\n  if op in (''create'',''edit'') then\n    for item in select value from jsonb_array_elements(intent->''changes'') loop\n      entry := catalog.entries->(item->>''id'');\n      if entry is null then raise exception using errcode = ''PT422'', message = ''UNKNOWN_TEXT_ID''; end if;\n      if item->>''field'' = ''translation'' and item->>''id'' like ''runtime.%'' and\n        language_private.parameters(entry->>''source'') <> language_private.parameters(item->>''value'') then\n        raise exception using errcode = ''PT422'', message = ''PARAMETER_MISMATCH'';\n      end if;\n      cell_key := (item->>''id'') || '':'' || (item->>''field'');\n      base_value := case when item->>''field'' = ''comment'' then '''' else entry->>''translation'' end;\n      if base_value is null then raise exception using errcode = ''PT422'', message = ''INVALID_CATALOG''; end if;\n      if item->>''value'' = base_value then new_cells := new_cells - cell_key;\n      else new_cells := jsonb_set(new_cells,array[cell_key],item->''value''); end if;\n    end loop;\n    if new_cells = coalesce(current_revision.cells,''{}''::jsonb) then\n      raise exception using errcode = ''PT422'', message = ''NO_CHANGES'';\n    end if;\n  else next_state := ''archived''; end if;\n  if octet_length(new_cells::text) > 33554432 then\n    raise exception using errcode = ''PT413'', message = ''REQUEST_TOO_LARGE'';\n  end if;\n  committed_at := clock_timestamp();\n  snapshot_hash := language_private.digest(jsonb_build_object(''catalog'',catalog.catalog_hash,\n    ''mapping'',catalog.mapping_hash,''locale'',catalog.locale,''cells'',new_cells));\n  if op = ''create'' then\n    insert into language_private.drafts(catalog_id,created_by,revision,created_at)\n      values(catalog.id,actor,1,committed_at) returning id into draft_id;\n  end if;\n  insert into language_private.revisions(draft_id,revision,state,cells,snapshot_hash,actor_id,reason,created_at)\n    values(draft_id,next_revision,next_state,new_cells,snapshot_hash,actor,\n      case when op = ''archive'' then payload->>''reason'' end,committed_at);\n  if op <> ''create'' then update language_private.drafts set revision = next_revision where id = draft_id; end if;\n  insert into public.admin_actions(admin_id,action,target_type,target_id,metadata)\n    values(actor,''language_draft.'' || op,''language_draft'',draft_id,jsonb_build_object(\n      ''revision'',next_revision,''state'',next_state,''snapshot_hash'',snapshot_hash,\n      ''changed_cells'',case when op in (''create'',''edit'') then jsonb_array_length(intent->''changes'') else 0 end))\n    returning id into audit_id;\n  result := jsonb_build_object(''draftId'',draft_id,''revision'',next_revision,''state'',next_state,\n    ''snapshotHash'',snapshot_hash,''committedAt'',committed_at,''auditId'',audit_id,''operation'',op,''intentHash'',intent_hash);\n  insert into language_private.receipts(actor_id,request_id,intent_hash,original_request_id,result,created_at)\n    values(actor,request_id,intent_hash,request_id,result,committed_at);\n  if op = ''create'' then insert into language_private.create_intents(actor_id,intent_hash,request_id) values(actor,intent_hash,request_id); end if;\n  return jsonb_build_object(''requestId'',request_id,''originalRequestId'',request_id,''replayed'',false,''result'',result,\n    ''head'',jsonb_build_object(''revision'',next_revision,''state'',next_state));\nexception\n  when sqlstate ''PT400'' or sqlstate ''PT401'' or sqlstate ''PT403'' or sqlstate ''PT404'' or sqlstate ''PT409''\n    or sqlstate ''PT413'' or sqlstate ''PT422'' or sqlstate ''PT429'' then raise;\n  when query_canceled or others then\n    raise exception using errcode = ''PT503'', message = ''DRAFT_UNAVAILABLE'';\nend;\n$function$\n"},{"acl":"{postgres=X/postgres}","name":"public.admin_language_draft_read","owner":"postgres","definition":"CREATE OR REPLACE FUNCTION public.admin_language_draft_read(payload jsonb)\n RETURNS jsonb\n LANGUAGE plpgsql\n SECURITY DEFINER\n SET search_path TO ''pg_catalog''\n SET statement_timeout TO ''10s''\n SET lock_timeout TO ''3s''\nAS $function$\ndeclare\n  op text;\n  page_limit integer;\n  draft language_private.drafts%rowtype;\n  cursor_draft language_private.drafts%rowtype;\n  catalog record;\n  selected language_private.revisions%rowtype;\n  summary jsonb;\n  items jsonb;\n  more boolean;\n  next_cursor jsonb := ''null''::jsonb;\n  revision_number bigint;\n  before_revision bigint;\n  after_cell text;\n  allowed text[] := array[''format'',''operation'',''limit''];\nbegin\n  perform language_private.require_admin();\n  if jsonb_typeof(payload) is distinct from ''object'' then\n    raise exception using errcode=''PT400'', message=''INVALID_REQUEST'';\n  end if;\n  if octet_length(payload::text) > 8192 then raise exception using errcode=''PT413'', message=''REQUEST_TOO_LARGE''; end if;\n  op := payload->>''operation'';\n  if payload->>''format'' is distinct from ''kurdlove.language-draft-read.v1'' or\n    jsonb_typeof(payload->''limit'') is distinct from ''number'' then\n    raise exception using errcode=''PT400'', message=''INVALID_REQUEST'';\n  end if;\n  if (payload->>''limit'')::numeric not between 1 and 50 or\n    trunc((payload->>''limit'')::numeric) <> (payload->>''limit'')::numeric then\n    raise exception using errcode=''PT400'', message=''INVALID_REQUEST'';\n  end if;\n  page_limit := (payload->>''limit'')::numeric::integer;\n  if op = ''list'' then\n    allowed := allowed || array[''locale'',''state'',''after''];\n    if not coalesce(language_private.text_ok(payload->''locale'',64),false) or\n      jsonb_typeof(payload->''state'') is distinct from ''string'' or\n      (payload->>''state'') not in (''all'',''draft'',''submitted'',''approved'',''archived'') or\n      (payload->''after'' is distinct from ''null''::jsonb and not language_private.uuid_ok(payload->''after'')) then\n      raise exception using errcode=''PT400'', message=''INVALID_REQUEST'';\n    end if;\n  elsif op in (''read'',''history'') then\n    allowed := allowed || array[''draftId''];\n    if not language_private.uuid_ok(payload->''draftId'') then raise exception using errcode=''PT400'', message=''INVALID_REQUEST''; end if;\n    if op = ''read'' then\n      allowed := allowed || array[''revision'',''after''];\n      if payload->''after'' is distinct from ''null''::jsonb then\n        after_cell := payload->>''after'';\n        if jsonb_typeof(payload->''after'') is distinct from ''string'' or\n          after_cell !~ ''^(runtime|dynamic|resource)\\.[0-9a-f]{64}:(translation|comment)$'' or\n          after_cell ~ ''[[:space:]]'' or payload->''revision'' = ''null''::jsonb then\n          raise exception using errcode=''PT400'', message=''INVALID_REQUEST'';\n        end if;\n      end if;\n    else allowed := allowed || array[''before'']; end if;\n    if (case when op=''read'' then payload->''revision'' else payload->''before'' end) is distinct from ''null''::jsonb then\n      if jsonb_typeof(case when op=''read'' then payload->''revision'' else payload->''before'' end) is distinct from ''number'' then\n        raise exception using errcode=''PT400'', message=''INVALID_REQUEST'';\n      end if;\n      if (case when op=''read'' then payload->>''revision'' else payload->>''before'' end)::numeric < 1 or\n        (case when op=''read'' then payload->>''revision'' else payload->>''before'' end)::numeric >= 9007199254740991 or\n        trunc((case when op=''read'' then payload->>''revision'' else payload->>''before'' end)::numeric) <>\n          (case when op=''read'' then payload->>''revision'' else payload->>''before'' end)::numeric then\n        raise exception using errcode=''PT400'', message=''INVALID_REQUEST'';\n      end if;\n      if op=''read'' then revision_number := (payload->>''revision'')::numeric::bigint;\n      else before_revision := (payload->>''before'')::numeric::bigint; end if;\n    end if;\n  else raise exception using errcode=''PT400'', message=''INVALID_REQUEST''; end if;\n  if not coalesce(language_private.exact_keys(payload,allowed),false) then\n    raise exception using errcode=''PT400'', message=''INVALID_REQUEST'';\n  end if;\n\n  if op = ''list'' then\n    if payload->''after'' <> ''null''::jsonb then\n      select d.* into cursor_draft from language_private.drafts d\n        join language_private.catalog_versions c on c.id=d.catalog_id\n        where d.id=(payload->>''after'')::uuid and c.locale=payload->>''locale'';\n      if not found then raise exception using errcode=''PT400'', message=''INVALID_CURSOR''; end if;\n    end if;\n    -- Project before materialization: whole-row arguments would detoast catalogs and cells into the page.\n    -- A single statement sees a consistent head/revision pair. The cursor uses immutable creation order.\n    with page as materialized (\n      select language_private.draft_summary(d.id,c.locale,c.catalog_hash,c.mapping_hash,d.revision,\n        r.state,r.snapshot_hash,d.created_at,r.created_at,coalesce(g.draft_enabled and g.catalog_id=c.id,false)) as item,\n        row_number() over(order by d.created_at desc,d.id desc) as n\n      from language_private.drafts d\n      join language_private.catalog_versions c on c.id=d.catalog_id\n      join language_private.revisions r on r.draft_id=d.id and r.revision=d.revision\n      left join language_private.registry g on g.locale=c.locale\n      where c.locale=payload->>''locale'' and (payload->>''state''=''all'' or r.state=payload->>''state'')\n        and (cursor_draft.id is null or (d.created_at,d.id)<(cursor_draft.created_at,cursor_draft.id))\n      order by d.created_at desc,d.id desc limit page_limit+1\n    ) select coalesce(jsonb_agg(item order by n)\n      filter(where n<=page_limit),''[]''::jsonb), count(*)>page_limit into items,more from page;\n    if more then next_cursor := items->(page_limit-1)->''draftId''; end if;\n    return jsonb_build_object(''format'',''kurdlove.language-draft-read.v1'',''operation'',op,''items'',items,''next'',next_cursor);\n  end if;\n\n  -- Keep the head stable through this call. Subsequent cell pages explicitly pin their immutable revision.\n  select d.* into draft from language_private.drafts d where d.id=(payload->>''draftId'')::uuid for share;\n  if not found then raise exception using errcode=''PT404'', message=''DRAFT_NOT_FOUND''; end if;\n  select c.id,c.locale,c.catalog_hash,c.mapping_hash into catalog from language_private.catalog_versions c where c.id=draft.catalog_id;\n  select language_private.draft_summary(draft.id,catalog.locale,catalog.catalog_hash,catalog.mapping_hash,draft.revision,\n    r.state,r.snapshot_hash,draft.created_at,r.created_at,coalesce(g.draft_enabled and g.catalog_id=catalog.id,false))\n    into summary from language_private.revisions r left join language_private.registry g on g.locale=catalog.locale\n    where r.draft_id=draft.id and r.revision=draft.revision;\n  if op=''history'' then\n    if before_revision is not null and not exists(select 1 from language_private.revisions r\n      where r.draft_id=draft.id and r.revision=before_revision) then\n      raise exception using errcode=''PT400'', message=''INVALID_CURSOR'';\n    end if;\n    with page as materialized (\n      select language_private.revision_summary(r.revision,r.state,r.snapshot_hash,r.actor_id,r.reason,r.created_at) as item,\n        row_number() over(order by r.revision desc) as n from language_private.revisions r\n      where r.draft_id=draft.id and r.revision<=draft.revision and (before_revision is null or r.revision<before_revision)\n      order by r.revision desc limit page_limit+1\n    ) select coalesce(jsonb_agg(item order by n)\n      filter(where n<=page_limit),''[]''::jsonb),count(*)>page_limit into items,more from page;\n    if more then next_cursor := items->(page_limit-1)->''revision''; end if;\n    return jsonb_build_object(''format'',''kurdlove.language-draft-read.v1'',''operation'',op,''draft'',summary,''items'',items,''next'',next_cursor);\n  end if;\n  select r.* into selected from language_private.revisions r\n    where r.draft_id=draft.id and r.revision=coalesce(revision_number,draft.revision);\n  if not found then raise exception using errcode=''PT404'', message=''REVISION_NOT_FOUND''; end if;\n  if after_cell is not null and not selected.cells ? after_cell then\n    raise exception using errcode=''PT400'', message=''INVALID_CURSOR'';\n  end if;\n  with page as materialized (\n    select key,value,row_number() over(order by key collate \"C\") as n from jsonb_each(selected.cells)\n    where after_cell is null or key collate \"C\">after_cell collate \"C\" order by key collate \"C\" limit page_limit+1\n  ) select coalesce(jsonb_agg(jsonb_build_object(''id'',split_part(key,'':'',1),''field'',split_part(key,'':'',2),''value'',value)\n    order by n) filter(where n<=page_limit),''[]''::jsonb),count(*)>page_limit into items,more from page;\n  if more then next_cursor := to_jsonb((items->(page_limit-1)->>''id'') || '':'' || (items->(page_limit-1)->>''field'')); end if;\n  return jsonb_build_object(''format'',''kurdlove.language-draft-read.v1'',''operation'',op,''draft'',summary,\n    ''revision'',language_private.revision_summary(selected.revision,selected.state,selected.snapshot_hash,\n      selected.actor_id,selected.reason,selected.created_at),''items'',items,''next'',next_cursor);\nexception\n  when sqlstate ''PT400'' or sqlstate ''PT401'' or sqlstate ''PT403'' or sqlstate ''PT404'' or sqlstate ''PT413'' then raise;\n  when query_canceled or others then raise exception using errcode=''PT503'',message=''DRAFT_UNAVAILABLE'';\nend;\n$function$\n"}],"relations":[{"acl":"{postgres=arwdDxtm/postgres}","rls":true,"kind":"r","name":"catalog_versions","index":null,"owner":"postgres","columns":[{"acl":null,"name":"id","type":"uuid","default":"gen_random_uuid()","dropped":false,"notNull":true,"identity":"","generated":""},{"acl":null,"name":"locale","type":"text","default":null,"dropped":false,"notNull":true,"identity":"","generated":""},{"acl":null,"name":"catalog_hash","type":"text","default":null,"dropped":false,"notNull":true,"identity":"","generated":""},{"acl":null,"name":"mapping_hash","type":"text","default":null,"dropped":false,"notNull":true,"identity":"","generated":""},{"acl":null,"name":"entries","type":"jsonb","default":null,"dropped":false,"notNull":true,"identity":"","generated":""},{"acl":null,"name":"created_at","type":"timestamp with time zone","default":"clock_timestamp()","dropped":false,"notNull":true,"identity":"","generated":""}],"options":null,"forceRls":false,"policies":0,"triggers":[{"name":"immutable_catalog","enabled":"O","definition":"CREATE TRIGGER immutable_catalog BEFORE DELETE OR UPDATE ON language_private.catalog_versions FOR EACH ROW EXECUTE FUNCTION language_private.immutable_row()"}],"constraints":[{"name":"catalog_versions_catalog_hash_check","enforced":true,"validated":true,"definition":"CHECK (((catalog_hash ~ ''^[0-9a-f]{64}$''::text) AND (length(catalog_hash) = 64)))"},{"name":"catalog_versions_entries_check","enforced":true,"validated":true,"definition":"CHECK (((jsonb_typeof(entries) = ''object''::text) AND (octet_length((entries)::text) <= 33554432)))"},{"name":"catalog_versions_locale_catalog_hash_mapping_hash_key","enforced":true,"validated":true,"definition":"UNIQUE (locale, catalog_hash, mapping_hash)"},{"name":"catalog_versions_locale_id_key","enforced":true,"validated":true,"definition":"UNIQUE (locale, id)"},{"name":"catalog_versions_mapping_hash_check","enforced":true,"validated":true,"definition":"CHECK (((mapping_hash ~ ''^[0-9a-f]{64}$''::text) AND (length(mapping_hash) = 64)))"},{"name":"catalog_versions_pkey","enforced":true,"validated":true,"definition":"PRIMARY KEY (id)"}],"persistence":"p"},{"acl":null,"rls":false,"kind":"i","name":"catalog_versions_locale_catalog_hash_mapping_hash_key","index":"CREATE UNIQUE INDEX catalog_versions_locale_catalog_hash_mapping_hash_key ON language_private.catalog_versions USING btree (locale, catalog_hash, mapping_hash)","owner":"postgres","columns":[{"acl":null,"name":"locale","type":"text","default":null,"dropped":false,"notNull":false,"identity":"","generated":""},{"acl":null,"name":"catalog_hash","type":"text","default":null,"dropped":false,"notNull":false,"identity":"","generated":""},{"acl":null,"name":"mapping_hash","type":"text","default":null,"dropped":false,"notNull":false,"identity":"","generated":""}],"options":null,"forceRls":false,"policies":0,"triggers":null,"constraints":null,"persistence":"p"},{"acl":null,"rls":false,"kind":"i","name":"catalog_versions_locale_id_key","index":"CREATE UNIQUE INDEX catalog_versions_locale_id_key ON language_private.catalog_versions USING btree (locale, id)","owner":"postgres","columns":[{"acl":null,"name":"locale","type":"text","default":null,"dropped":false,"notNull":false,"identity":"","generated":""},{"acl":null,"name":"id","type":"uuid","default":null,"dropped":false,"notNull":false,"identity":"","generated":""}],"options":null,"forceRls":false,"policies":0,"triggers":null,"constraints":null,"persistence":"p"},{"acl":null,"rls":false,"kind":"i","name":"catalog_versions_pkey","index":"CREATE UNIQUE INDEX catalog_versions_pkey ON language_private.catalog_versions USING btree (id)","owner":"postgres","columns":[{"acl":null,"name":"id","type":"uuid","default":null,"dropped":false,"notNull":false,"identity":"","generated":""}],"options":null,"forceRls":false,"policies":0,"triggers":null,"constraints":null,"persistence":"p"},{"acl":"{postgres=arwdDxtm/postgres}","rls":true,"kind":"r","name":"create_intents","index":null,"owner":"postgres","columns":[{"acl":null,"name":"actor_id","type":"uuid","default":null,"dropped":false,"notNull":true,"identity":"","generated":""},{"acl":null,"name":"intent_hash","type":"text","default":null,"dropped":false,"notNull":true,"identity":"","generated":""},{"acl":null,"name":"request_id","type":"uuid","default":null,"dropped":false,"notNull":true,"identity":"","generated":""}],"options":null,"forceRls":false,"policies":0,"triggers":[{"name":"immutable_intent","enabled":"O","definition":"CREATE TRIGGER immutable_intent BEFORE DELETE OR UPDATE ON language_private.create_intents FOR EACH ROW EXECUTE FUNCTION language_private.immutable_row()"}],"constraints":[{"name":"create_intents_actor_id_request_id_fkey","enforced":true,"validated":true,"definition":"FOREIGN KEY (actor_id, request_id) REFERENCES language_private.receipts(actor_id, request_id) DEFERRABLE INITIALLY DEFERRED"},{"name":"create_intents_pkey","enforced":true,"validated":true,"definition":"PRIMARY KEY (actor_id, intent_hash)"}],"persistence":"p"},{"acl":null,"rls":false,"kind":"i","name":"create_intents_pkey","index":"CREATE UNIQUE INDEX create_intents_pkey ON language_private.create_intents USING btree (actor_id, intent_hash)","owner":"postgres","columns":[{"acl":null,"name":"actor_id","type":"uuid","default":null,"dropped":false,"notNull":false,"identity":"","generated":""},{"acl":null,"name":"intent_hash","type":"text","default":null,"dropped":false,"notNull":false,"identity":"","generated":""}],"options":null,"forceRls":false,"policies":0,"triggers":null,"constraints":null,"persistence":"p"},{"acl":"{postgres=arwdDxtm/postgres}","rls":true,"kind":"r","name":"drafts","index":null,"owner":"postgres","columns":[{"acl":null,"name":"id","type":"uuid","default":"gen_random_uuid()","dropped":false,"notNull":true,"identity":"","generated":""},{"acl":null,"name":"catalog_id","type":"uuid","default":null,"dropped":false,"notNull":true,"identity":"","generated":""},{"acl":null,"name":"created_by","type":"uuid","default":null,"dropped":false,"notNull":true,"identity":"","generated":""},{"acl":null,"name":"revision","type":"bigint","default":null,"dropped":false,"notNull":true,"identity":"","generated":""},{"acl":null,"name":"created_at","type":"timestamp with time zone","default":"clock_timestamp()","dropped":false,"notNull":true,"identity":"","generated":""}],"options":null,"forceRls":false,"policies":0,"triggers":null,"constraints":[{"name":"draft_current_revision","enforced":true,"validated":true,"definition":"FOREIGN KEY (id, revision) REFERENCES language_private.revisions(draft_id, revision) DEFERRABLE INITIALLY DEFERRED"},{"name":"drafts_catalog_id_fkey","enforced":true,"validated":true,"definition":"FOREIGN KEY (catalog_id) REFERENCES language_private.catalog_versions(id)"},{"name":"drafts_pkey","enforced":true,"validated":true,"definition":"PRIMARY KEY (id)"},{"name":"drafts_revision_check","enforced":true,"validated":true,"definition":"CHECK (((revision > 0) AND (revision < ''9007199254740991''::bigint)))"}],"persistence":"p"},{"acl":null,"rls":false,"kind":"i","name":"drafts_pkey","index":"CREATE UNIQUE INDEX drafts_pkey ON language_private.drafts USING btree (id)","owner":"postgres","columns":[{"acl":null,"name":"id","type":"uuid","default":null,"dropped":false,"notNull":false,"identity":"","generated":""}],"options":null,"forceRls":false,"policies":0,"triggers":null,"constraints":null,"persistence":"p"},{"acl":null,"rls":false,"kind":"i","name":"language_draft_list","index":"CREATE INDEX language_draft_list ON language_private.drafts USING btree (created_at DESC, id DESC)","owner":"postgres","columns":[{"acl":null,"name":"created_at","type":"timestamp with time zone","default":null,"dropped":false,"notNull":false,"identity":"","generated":""},{"acl":null,"name":"id","type":"uuid","default":null,"dropped":false,"notNull":false,"identity":"","generated":""}],"options":null,"forceRls":false,"policies":0,"triggers":null,"constraints":null,"persistence":"p"},{"acl":null,"rls":false,"kind":"i","name":"language_receipt_rate","index":"CREATE INDEX language_receipt_rate ON language_private.receipts USING btree (actor_id, created_at)","owner":"postgres","columns":[{"acl":null,"name":"actor_id","type":"uuid","default":null,"dropped":false,"notNull":false,"identity":"","generated":""},{"acl":null,"name":"created_at","type":"timestamp with time zone","default":null,"dropped":false,"notNull":false,"identity":"","generated":""}],"options":null,"forceRls":false,"policies":0,"triggers":null,"constraints":null,"persistence":"p"},{"acl":"{postgres=arwdDxtm/postgres}","rls":true,"kind":"r","name":"receipts","index":null,"owner":"postgres","columns":[{"acl":null,"name":"actor_id","type":"uuid","default":null,"dropped":false,"notNull":true,"identity":"","generated":""},{"acl":null,"name":"request_id","type":"uuid","default":null,"dropped":false,"notNull":true,"identity":"","generated":""},{"acl":null,"name":"intent_hash","type":"text","default":null,"dropped":false,"notNull":true,"identity":"","generated":""},{"acl":null,"name":"original_request_id","type":"uuid","default":null,"dropped":false,"notNull":true,"identity":"","generated":""},{"acl":null,"name":"result","type":"jsonb","default":null,"dropped":false,"notNull":true,"identity":"","generated":""},{"acl":null,"name":"created_at","type":"timestamp with time zone","default":"clock_timestamp()","dropped":false,"notNull":true,"identity":"","generated":""}],"options":null,"forceRls":false,"policies":0,"triggers":[{"name":"immutable_receipt","enabled":"O","definition":"CREATE TRIGGER immutable_receipt BEFORE DELETE OR UPDATE ON language_private.receipts FOR EACH ROW EXECUTE FUNCTION language_private.immutable_row()"}],"constraints":[{"name":"receipts_actor_id_original_request_id_fkey","enforced":true,"validated":true,"definition":"FOREIGN KEY (actor_id, original_request_id) REFERENCES language_private.receipts(actor_id, request_id) DEFERRABLE INITIALLY DEFERRED"},{"name":"receipts_intent_hash_check","enforced":true,"validated":true,"definition":"CHECK ((length(intent_hash) = 64))"},{"name":"receipts_pkey","enforced":true,"validated":true,"definition":"PRIMARY KEY (actor_id, request_id)"}],"persistence":"p"},{"acl":null,"rls":false,"kind":"i","name":"receipts_pkey","index":"CREATE UNIQUE INDEX receipts_pkey ON language_private.receipts USING btree (actor_id, request_id)","owner":"postgres","columns":[{"acl":null,"name":"actor_id","type":"uuid","default":null,"dropped":false,"notNull":false,"identity":"","generated":""},{"acl":null,"name":"request_id","type":"uuid","default":null,"dropped":false,"notNull":false,"identity":"","generated":""}],"options":null,"forceRls":false,"policies":0,"triggers":null,"constraints":null,"persistence":"p"},{"acl":"{postgres=arwdDxtm/postgres}","rls":true,"kind":"r","name":"registry","index":null,"owner":"postgres","columns":[{"acl":null,"name":"locale","type":"text","default":null,"dropped":false,"notNull":true,"identity":"","generated":""},{"acl":null,"name":"catalog_id","type":"uuid","default":null,"dropped":false,"notNull":true,"identity":"","generated":""},{"acl":null,"name":"draft_enabled","type":"boolean","default":"false","dropped":false,"notNull":true,"identity":"","generated":""}],"options":null,"forceRls":false,"policies":0,"triggers":null,"constraints":[{"name":"registry_locale_catalog_id_fkey","enforced":true,"validated":true,"definition":"FOREIGN KEY (locale, catalog_id) REFERENCES language_private.catalog_versions(locale, id)"},{"name":"registry_pkey","enforced":true,"validated":true,"definition":"PRIMARY KEY (locale)"}],"persistence":"p"},{"acl":null,"rls":false,"kind":"i","name":"registry_pkey","index":"CREATE UNIQUE INDEX registry_pkey ON language_private.registry USING btree (locale)","owner":"postgres","columns":[{"acl":null,"name":"locale","type":"text","default":null,"dropped":false,"notNull":false,"identity":"","generated":""}],"options":null,"forceRls":false,"policies":0,"triggers":null,"constraints":null,"persistence":"p"},{"acl":"{postgres=arwdDxtm/postgres}","rls":true,"kind":"r","name":"revisions","index":null,"owner":"postgres","columns":[{"acl":null,"name":"draft_id","type":"uuid","default":null,"dropped":false,"notNull":true,"identity":"","generated":""},{"acl":null,"name":"revision","type":"bigint","default":null,"dropped":false,"notNull":true,"identity":"","generated":""},{"acl":null,"name":"state","type":"text","default":null,"dropped":false,"notNull":true,"identity":"","generated":""},{"acl":null,"name":"cells","type":"jsonb","default":null,"dropped":false,"notNull":true,"identity":"","generated":""},{"acl":null,"name":"snapshot_hash","type":"text","default":null,"dropped":false,"notNull":true,"identity":"","generated":""},{"acl":null,"name":"actor_id","type":"uuid","default":null,"dropped":false,"notNull":true,"identity":"","generated":""},{"acl":null,"name":"reason","type":"text","default":null,"dropped":false,"notNull":false,"identity":"","generated":""},{"acl":null,"name":"created_at","type":"timestamp with time zone","default":"clock_timestamp()","dropped":false,"notNull":true,"identity":"","generated":""}],"options":null,"forceRls":false,"policies":0,"triggers":[{"name":"immutable_revision","enabled":"O","definition":"CREATE TRIGGER immutable_revision BEFORE DELETE OR UPDATE ON language_private.revisions FOR EACH ROW EXECUTE FUNCTION language_private.immutable_row()"}],"constraints":[{"name":"revisions_cells_check","enforced":true,"validated":true,"definition":"CHECK (((jsonb_typeof(cells) = ''object''::text) AND (octet_length((cells)::text) <= 33554432)))"},{"name":"revisions_draft_id_fkey","enforced":true,"validated":true,"definition":"FOREIGN KEY (draft_id) REFERENCES language_private.drafts(id)"},{"name":"revisions_pkey","enforced":true,"validated":true,"definition":"PRIMARY KEY (draft_id, revision)"},{"name":"revisions_revision_check","enforced":true,"validated":true,"definition":"CHECK (((revision > 0) AND (revision < ''9007199254740991''::bigint)))"},{"name":"revisions_snapshot_hash_check","enforced":true,"validated":true,"definition":"CHECK ((length(snapshot_hash) = 64))"},{"name":"revisions_state_check","enforced":true,"validated":true,"definition":"CHECK ((state = ANY (ARRAY[''draft''::text, ''submitted''::text, ''approved''::text, ''archived''::text])))"}],"persistence":"p"},{"acl":null,"rls":false,"kind":"i","name":"revisions_pkey","index":"CREATE UNIQUE INDEX revisions_pkey ON language_private.revisions USING btree (draft_id, revision)","owner":"postgres","columns":[{"acl":null,"name":"draft_id","type":"uuid","default":null,"dropped":false,"notNull":false,"identity":"","generated":""},{"acl":null,"name":"revision","type":"bigint","default":null,"dropped":false,"notNull":false,"identity":"","generated":""}],"options":null,"forceRls":false,"policies":0,"triggers":null,"constraints":null,"persistence":"p"}]}'::jsonb then raise exception 'C02_BASELINE_DRIFT'; end if;
 if exists(select 1 from language_private.registry where draft_enabled) then raise exception 'C02_DRAFTS_MUST_BE_DISABLED'; end if;
 if exists(select 1 from language_private.revisions where state='approved') then raise exception 'C02_LEGACY_APPROVAL_REQUIRES_REVIEW'; end if;
end $$;

do $$ begin
  if to_regclass('language_private.revisions') is null then raise exception 'DRAFT_STORAGE_REQUIRED'; end if;
  if exists (select 1 from pg_attribute where attrelid='language_private.revisions'::regclass
    and attname='review_evidence' and not attisdropped and atttypid <> 'jsonb'::regtype) then
    raise exception 'REVIEW_COLUMN_DRIFT';
  end if;
end $$;
alter table language_private.revisions add column if not exists review_evidence jsonb;
alter table language_private.revisions add constraint release_review_evidence_shape check (
  review_evidence is null or (jsonb_typeof(review_evidence)='object' and octet_length(review_evidence::text)<=8192));
alter table language_private.revisions add constraint release_approval_requires_evidence check (
  state<>'approved' or review_evidence is not null);

create role language_release_executor nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create schema language_release_private;
revoke all on schema language_release_private from public,anon,authenticated,service_role;
grant usage on schema language_release_private,language_private to language_release_executor;
grant execute on function language_private.require_admin(),language_private.digest(jsonb) to language_release_executor;

create table language_release_private.scopes (
  scope text primary key check (scope ~ '^[a-f0-9]{64}$' and length(scope)=64),
  build jsonb not null check ((jsonb_typeof(build)='object' and build->>'scope'=scope and octet_length(build::text)<=2097152) is true),
  enabled boolean not null default false
);
create table language_release_private.evidence (
  scope text not null references language_release_private.scopes(scope),
  sha256 text not null check (length(sha256)=64),
  body bytea not null check (octet_length(body) between 1 and 10485760),
  created_by uuid not null references public.profiles(user_id),
  created_at timestamptz not null default clock_timestamp(),
  primary key(scope,sha256), check (encode(sha256(body),'hex')=sha256)
);
create table language_release_private.evidence_bindings (
  scope text not null,
  sha256 text not null,
  draft_id uuid not null,
  reviewed_revision bigint not null,
  snapshot_hash text not null check (snapshot_hash ~ '^[a-f0-9]{64}$' and length(snapshot_hash)=64),
  actor_id uuid not null references public.profiles(user_id),
  request_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key(scope,actor_id,request_id),
  unique(scope,draft_id,reviewed_revision,snapshot_hash,sha256,actor_id),
  foreign key(scope,sha256) references language_release_private.evidence(scope,sha256),
  foreign key(draft_id,reviewed_revision) references language_private.revisions(draft_id,revision)
);
create table language_release_private.artifacts (
  scope text not null references language_release_private.scopes(scope),
  sha256 text not null check (length(sha256)=64),
  artifact jsonb not null check ((jsonb_typeof(artifact)='object' and artifact->>'scope'=scope and
    jsonb_typeof(artifact->'pin')='object' and jsonb_typeof(artifact->'body')='string' and
    jsonb_typeof(artifact->'provenance')='object') is true),
  created_at timestamptz not null default clock_timestamp(),
  primary key(scope,sha256),
  check ((artifact->'pin'->>'sha256'=sha256 and encode(sha256(convert_to(artifact->>'body','UTF8')),'hex')=sha256) is true),
  check (octet_length(artifact->>'body') between 1 and 2097152),
  check (((artifact->'pin'->>'bytes')::integer=octet_length(artifact->>'body') and
    (artifact->'pin'->>'version')::bigint>0 and (artifact->'pin'->>'version')::bigint<9007199254740991) is true)
);
create table language_release_private.audit (
  scope text not null references language_release_private.scopes(scope),
  sequence bigint not null check (sequence>0 and sequence<9007199254740991),
  actor_id uuid not null references public.profiles(user_id),
  request_id uuid not null,
  event jsonb not null check (jsonb_typeof(event)='object' and octet_length(event::text)<=16384),
  created_at timestamptz not null default clock_timestamp(),
  primary key(scope,sequence), unique(scope,actor_id,request_id),
  check ((event->>'scope'=scope and (event->>'sequence')::bigint=sequence and
    (event->>'actorId')::uuid=actor_id and (event->>'requestId')::uuid=request_id) is true)
);
create table language_release_private.receipts (
  scope text not null,
  actor_id uuid not null,
  request_id uuid not null,
  sequence bigint not null,
  receipt jsonb not null check (jsonb_typeof(receipt)='object' and octet_length(receipt::text)<=32768),
  primary key(scope,actor_id,request_id), unique(scope,sequence),
  foreign key(scope,actor_id,request_id) references language_release_private.audit(scope,actor_id,request_id) deferrable initially deferred,
  foreign key(scope,sequence) references language_release_private.audit(scope,sequence) deferrable initially deferred,
  check (((receipt->'result'->>'sequence')::bigint=sequence and receipt->'result'->'release'->>'scope'=scope) is true)
);
alter table language_release_private.audit add constraint audit_requires_receipt
  foreign key(scope,actor_id,request_id) references language_release_private.receipts(scope,actor_id,request_id) deferrable initially deferred;
create table language_release_private.heads (
  scope text primary key references language_release_private.scopes(scope),
  value jsonb not null check ((jsonb_typeof(value)='object' and octet_length(value::text)<=4096 and value->'release'->>'scope'=scope) is true),
  sequence bigint generated always as ((value->>'sequence')::bigint) stored not null,
  audit_sequence bigint generated always as (nullif((value->>'sequence')::bigint,0)) stored,
  check (sequence>=0 and sequence<9007199254740991),
  foreign key(scope,audit_sequence) references language_release_private.audit(scope,sequence) deferrable initially deferred
);

create function language_release_private.protect_head() returns trigger
language plpgsql set search_path=pg_catalog as $$ begin
  if new.scope<>old.scope or (new.value->>'sequence')::bigint<>(old.value->>'sequence')::bigint+1 then
    raise exception 'RELEASE_SEQUENCE_REQUIRED';
  end if;
  return new;
end $$;
create trigger advance_head before update on language_release_private.heads
  for each row execute function language_release_private.protect_head();
create function language_release_private.protect_build() returns trigger
language plpgsql set search_path=pg_catalog as $$ begin
  if new.scope<>old.scope or new.build<>old.build then raise exception 'IMMUTABLE_BUILD'; end if;
  return new;
end $$;
create trigger immutable_build before update on language_release_private.scopes
  for each row execute function language_release_private.protect_build();

-- Keep the existing admin/MFA policy intact. Lock order matches the draft writer:
-- profile (require_admin), registry, draft, then immutable revision/catalog reads.
create function language_release_private.lock_scope(target_scope text) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare b jsonb; begin
  perform language_private.require_admin();
  select build into b from language_release_private.scopes where scope=target_scope and enabled for share;
  if b is null then raise exception 'RELEASE_DISABLED'; end if;
  return b;
end $$;
create function language_release_private.lock_source(target_scope text,target_draft uuid,target_revision bigint) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare d record; c record; g record; h record; r record; b jsonb;
begin
  perform language_private.require_admin();
  select build into b from language_release_private.scopes where scope=target_scope and enabled for share;
  if b is null then raise exception 'RELEASE_DISABLED'; end if;
  select cv.* into c from language_private.catalog_versions cv join language_private.drafts dd on dd.catalog_id=cv.id where dd.id=target_draft;
  if c.id is null or c.locale<>b->>'locale' or c.catalog_hash<>b->>'sourceHash' then raise exception 'STALE_SOURCE'; end if;
  select * into g from language_private.registry where locale=c.locale for share;
  select * into d from language_private.drafts where id=target_draft for share;
  if d.id is null then raise exception 'APPROVAL_REQUIRED'; end if;
  select * into h from language_private.revisions where draft_id=d.id and revision=d.revision;
  select * into r from language_private.revisions where draft_id=d.id and revision=target_revision;
  if r.draft_id is null then raise exception 'APPROVAL_REQUIRED'; end if;
  return jsonb_build_object('saved',jsonb_build_object(
    'draft',jsonb_build_object('draftId',d.id,'base',jsonb_build_object('locale',c.locale,'catalogHash',c.catalog_hash,'mappingHash',c.mapping_hash),
      'revision',d.revision,'state',h.state,'snapshotHash',h.snapshot_hash,'createdAt',d.created_at,'updatedAt',h.created_at,
      'sourceCurrent',coalesce(g.catalog_id=c.id and g.draft_enabled,false)),
    'revision',jsonb_build_object('revision',r.revision,'state',r.state,'snapshotHash',r.snapshot_hash,'actorId',r.actor_id,
      'reason',r.reason,'createdAt',r.created_at,'reviewEvidenceId',r.review_evidence->>'id','reviewEvidence',r.review_evidence),
    'cells',coalesce((select jsonb_agg(jsonb_build_object('id',split_part(key,':',1),'field',split_part(key,':',2),'value',value) order by key collate "C") from jsonb_each(r.cells)),'[]'::jsonb)),
    'catalog',jsonb_build_object('locale',c.locale,'catalogHash',c.catalog_hash,'mappingHash',c.mapping_hash,
      'appVersion',b->>'appVersion','current',coalesce(g.catalog_id=c.id and g.draft_enabled,false),'entries',c.entries));
end $$;

create function language_release_private.check_release_commit() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
declare h jsonb; r jsonb; previous_release jsonb;
begin
  select value into h from language_release_private.heads where scope=new.scope;
  select receipt into r from language_release_private.receipts
    where scope=new.scope and actor_id=new.actor_id and request_id=new.request_id and sequence=new.sequence;
  if new.sequence=1 then
    previous_release:=jsonb_build_object('scope',new.scope,'active',null,'fallback',null);
  else
    select event->'next' into previous_release from language_release_private.audit where scope=new.scope and sequence=new.sequence-1;
  end if;
  if h is null or r is null or previous_release is null or
    h is distinct from r->'result' or (h->>'sequence')::bigint is distinct from new.sequence or
    h->'release' is distinct from new.event->'next' or previous_release is distinct from new.event->'previous' then
    raise exception 'RELEASE_COMMIT_MISMATCH';
  end if;
  return new;
end $$;
create constraint trigger release_commit_consistency after insert on language_release_private.audit
  deferrable initially deferred for each row execute function language_release_private.check_release_commit();

do $$ declare item text; begin
  foreach item in array array['scopes','evidence','evidence_bindings','artifacts','audit','receipts','heads'] loop
    execute format('alter table language_release_private.%I enable row level security',item);
    execute format('revoke all on language_release_private.%I from public,anon,authenticated,service_role',item);
    execute format('create policy executor_only on language_release_private.%I to language_release_executor
      using (scope=current_setting(''kurdlove.language_release_scope'',true) and language_release_private.lock_scope(scope) is not null)
      with check (scope=current_setting(''kurdlove.language_release_scope'',true) and language_release_private.lock_scope(scope) is not null)',item);
    if item not in ('scopes','heads') then
      execute format('create trigger immutable_row before update or delete on language_release_private.%I for each row execute function language_private.immutable_row()',item);
      execute format('grant select,insert on language_release_private.%I to language_release_executor',item);
    else
      execute format('grant select on language_release_private.%I to language_release_executor',item);
    end if;
  end loop;
end $$;
grant update(value) on language_release_private.heads to language_release_executor;
revoke all on all functions in schema language_release_private from public,anon,authenticated,service_role;
grant execute on function language_release_private.lock_source(text,uuid,bigint) to language_release_executor;
grant execute on function language_release_private.lock_scope(text) to language_release_executor;
do $$ begin
 if to_regclass('language_release_private.heads') is null then raise exception 'RELEASE_STORAGE_REQUIRED'; end if;
 if to_regnamespace('language_delivery_private') is not null or exists(select 1 from pg_roles where rolname='language_delivery_reader') then
   raise exception 'DELIVERY_ALREADY_PRESENT'; end if;
end $$;
create role language_delivery_reader nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create schema language_delivery_private;
revoke all on schema language_delivery_private from public,anon,authenticated,service_role;
grant usage on schema language_delivery_private to language_delivery_reader;

create function language_delivery_private.read_release(target_scope text) returns jsonb
language sql stable security definer set search_path=pg_catalog set statement_timeout='3s' as $$
 select jsonb_build_object('sequence',h.sequence,'release',h.value->'release')
 from language_release_private.heads h join language_release_private.scopes s using(scope)
 where s.enabled and h.scope=target_scope;
$$;

create function language_delivery_private.read_artifact(target_scope text,target_hash text) returns jsonb
language sql stable security definer set search_path=pg_catalog set statement_timeout='3s' as $$
 select jsonb_build_object('body',a.artifact->>'body','pin',a.artifact->'pin')
 from language_release_private.artifacts a join language_release_private.scopes s using(scope)
 join language_release_private.heads h using(scope)
 where s.enabled and a.scope=target_scope and a.sha256=target_hash and
   (h.value->'release'->'active'->>'sha256'=target_hash or h.value->'release'->'fallback'->>'sha256'=target_hash);
$$;
revoke all on all functions in schema language_delivery_private from public,anon,authenticated,service_role;
grant execute on function language_delivery_private.read_release(text) to language_delivery_reader;
grant execute on function language_delivery_private.read_artifact(text,text) to language_delivery_reader;
do $$ begin
 if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace,
   lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
   where n.nspname='language_delivery_private' and a.grantee not in
     (select oid from pg_roles where rolname in ('postgres','language_delivery_reader'))) then
   raise exception 'UNEXPECTED_DELIVERY_GRANT'; end if;
end $$;
CREATE OR REPLACE FUNCTION language_private.parameters(value text)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
  select case when not coalesce(language_private.text_ok(to_jsonb(value), 32767, true), false) or
    regexp_replace(value, '(\{\{[A-Za-z0-9_]+\}\}|\{[A-Za-z0-9_]+\})', '', 'g') ~ '[{}]'
    then null else
      (select coalesce(array_agg(matches[1] order by matches[1] collate "C"), '{}'::text[])
       from regexp_matches(value, '(\{\{[A-Za-z0-9_]+\}\}|\{[A-Za-z0-9_]+\})', 'g') as matches)
    end;
$function$
;
CREATE OR REPLACE FUNCTION public.admin_language_draft_command(payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
 SET statement_timeout TO '10s'
 SET lock_timeout TO '3s'
AS $function$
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
$function$
;
CREATE OR REPLACE FUNCTION public.admin_language_draft_read(payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
 SET statement_timeout TO '10s'
 SET lock_timeout TO '3s'
AS $function$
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
      select language_private.revision_summary(r.revision,r.state,r.snapshot_hash,r.actor_id,r.reason,r.created_at)
        || jsonb_build_object('reviewEvidenceId',r.review_evidence->>'id') as item,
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
      selected.actor_id,selected.reason,selected.created_at) || jsonb_build_object(
        'reviewEvidenceId',selected.review_evidence->>'id','reviewEvidence',selected.review_evidence),
    'items',items,'next',next_cursor);
exception
  when sqlstate 'PT400' or sqlstate 'PT401' or sqlstate 'PT403' or sqlstate 'PT404' or sqlstate 'PT413' then raise;
  when query_canceled or others then raise exception using errcode='PT503',message='DRAFT_UNAVAILABLE';
end;
$function$
;
-- CREATE OR REPLACE retains existing ownership and grants. No client grant or MFA change is included.
do $$ begin
 if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.proname in ('admin_language_draft_command','admin_language_draft_read')
   and (has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute')
     or has_function_privilege('service_role',p.oid,'execute'))) then raise exception 'C02_RPC_MUST_REMAIN_DISABLED'; end if;
 if exists(select 1 from language_release_private.scopes) then raise exception 'C02_RELEASE_MUST_REMAIN_DISABLED'; end if;
 if exists (
   select 1 from (
     select a.grantee from pg_class c join pg_namespace n on n.oid=c.relnamespace,
       lateral aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
       where n.nspname='language_release_private' and c.relkind='r'
     union all select a.grantee from pg_proc p join pg_namespace n on n.oid=p.pronamespace,
       lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where n.nspname='language_release_private'
     union all select a.grantee from pg_namespace n,
       lateral aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a where n.nspname='language_release_private'
   ) grants where grantee not in (select oid from pg_roles where rolname in ('postgres','language_release_executor'))
 ) then raise exception 'C02_UNEXPECTED_RELEASE_GRANT'; end if;
end $$;

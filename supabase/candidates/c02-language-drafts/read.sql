-- Inactive C02 read companion. Install only after schema.sql in an isolated acceptance target.
begin;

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
$$;
revoke all on function language_private.draft_summary(uuid,text,text,text,bigint,text,text,timestamptz,timestamptz,boolean) from public,anon,authenticated,service_role;
revoke all on function language_private.revision_summary(bigint,text,text,uuid,text,timestamptz) from public,anon,authenticated,service_role;
revoke all on function public.admin_language_draft_read(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.admin_language_draft_read(jsonb) to authenticated;
commit;

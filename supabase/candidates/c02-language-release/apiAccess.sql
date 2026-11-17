-- Disabled, additive C02 candidate. Requires apiCommit.sql; installs no keys or enabled rows.
-- Fixed POST RPCs only. Reads take authorization/source locks, but perform no persistent writes.
begin;

create role language_release_api_reader nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role language_release_api_evidence nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant usage on schema language_private,language_release_private,language_release_api_private
  to language_release_api_reader,language_release_api_evidence;
grant execute on function language_private.exact_keys(jsonb,text[]),language_private.uuid_ok(jsonb),language_private.digest(jsonb),
  language_release_private.lock_scope(text),language_release_private.lock_source(text,uuid,bigint)
  to language_release_api_reader,language_release_api_evidence;
grant usage on schema auth to language_release_api_evidence;
grant execute on function auth.uid() to language_release_api_evidence;

grant select on language_release_private.heads,language_release_private.receipts,language_release_private.artifacts,
  language_release_private.evidence,language_release_private.evidence_bindings to language_release_api_reader;
grant select on language_release_private.heads,language_release_private.evidence,language_release_private.evidence_bindings
  to language_release_api_evidence;
grant insert on language_release_private.evidence,language_release_private.evidence_bindings to language_release_api_evidence;
-- FOR UPDATE needs this column privilege; RLS still forbids changing a head.
grant update(value) on language_release_private.heads to language_release_api_evidence;

do $$ declare item text; begin
  foreach item in array array['heads','receipts','artifacts','evidence','evidence_bindings'] loop
    execute format('create policy api_reader on language_release_private.%I for select to language_release_api_reader
      using (scope=current_setting(''kurdlove.language_release_scope'',true) and language_release_private.lock_scope(scope) is not null)',item);
  end loop;
  foreach item in array array['heads','evidence','evidence_bindings'] loop
    execute format('create policy api_evidence_reader on language_release_private.%I for select to language_release_api_evidence
      using (scope=current_setting(''kurdlove.language_release_scope'',true) and language_release_private.lock_scope(scope) is not null)',item);
  end loop;
end $$;
create policy api_evidence_head_lock on language_release_private.heads for update to language_release_api_evidence
  using (scope=current_setting('kurdlove.language_release_scope',true)) with check (false);
create policy api_evidence_insert on language_release_private.evidence for insert to language_release_api_evidence
  with check (scope=current_setting('kurdlove.language_release_scope',true) and created_by=auth.uid()
    and language_release_private.lock_scope(scope) is not null);
create policy api_evidence_binding_insert on language_release_private.evidence_bindings for insert to language_release_api_evidence
  with check (scope=current_setting('kurdlove.language_release_scope',true) and actor_id=auth.uid()
    and language_release_private.lock_scope(scope) is not null);

-- Purpose-separated proof verification runs under the existing key verifier, not the read/upload roles.
create function language_release_api_private.verify_request(payload text,proof text,purpose text) returns jsonb
language plpgsql volatile security definer set search_path=pg_catalog as $$
declare actor uuid; claims jsonb; actor_exp numeric; envelope jsonb; now_epoch numeric;
  secret bytea; expected_mac bytea; build jsonb; target_scope text;
begin
  if purpose is null or purpose not in ('read','evidence') then raise sqlstate 'PT400' using message='INVALID_REQUEST'; end if;
  actor:=language_private.require_admin(); claims:=auth.jwt(); now_epoch:=extract(epoch from clock_timestamp());
  if jsonb_typeof(claims->'exp') is distinct from 'number' then raise sqlstate 'PT401' using message='SESSION_EXPIRED'; end if;
  actor_exp:=(claims->>'exp')::numeric;
  if actor_exp<=now_epoch then raise sqlstate 'PT401' using message='SESSION_EXPIRED'; end if;
  if payload is null or octet_length(payload) not between 1 and (case when purpose='read' then 4096 else 14680064 end) or
    proof is null or length(proof)<>64 or proof !~ '^[a-f0-9]{64}$' then
    raise sqlstate 'PT400' using message='INVALID_REQUEST';
  end if;
  envelope:=payload::jsonb;
  if (language_private.exact_keys(envelope,array['format','keyId','issuedAt','expiresAt','actorId','actorExpiresAt','request']) and
    envelope->>'format'='kurdlove.language-release-'||purpose||'.v1' and
    envelope->>'actorId'=actor::text and jsonb_typeof(envelope->'actorExpiresAt')='number' and
    (envelope->>'actorExpiresAt')::numeric=actor_exp and
    jsonb_typeof(envelope->'issuedAt')='number' and jsonb_typeof(envelope->'expiresAt')='number' and
    (envelope->>'issuedAt')::numeric<=now_epoch and (envelope->>'issuedAt')::numeric>=now_epoch-60 and
    (envelope->>'expiresAt')::numeric>now_epoch and (envelope->>'expiresAt')::numeric<=(envelope->>'issuedAt')::numeric+60 and
    (envelope->>'expiresAt')::numeric<=actor_exp and jsonb_typeof(envelope->'request')='object') is not true then
    raise sqlstate 'PT403' using message='PRODUCER_REQUIRED';
  end if;
  target_scope:=envelope->'request'->>'scope';
  if length(target_scope) is distinct from 64 or target_scope !~ '^[a-f0-9]{64}$' then
    raise sqlstate 'PT400' using message='INVALID_REQUEST';
  end if;
  perform set_config('kurdlove.language_release_scope',target_scope,true);
  build:=language_release_private.lock_scope(target_scope);
  select k.secret into secret from language_release_api_private.producer_keys k
    where k.scope=target_scope and k.key_id=(envelope->>'keyId')::uuid and k.enabled for share;
  if secret is null then raise sqlstate 'PT403' using message='PRODUCER_REQUIRED'; end if;
  expected_mac:=extensions.hmac(convert_to('KurdLove/C02/'||purpose||E'/v1\n'||payload,'UTF8'),secret,'sha256');
  if extensions.hmac(decode(proof,'hex'),secret,'sha256')<>extensions.hmac(expected_mac,secret,'sha256') then
    raise sqlstate 'PT403' using message='PRODUCER_REQUIRED';
  end if;
  secret:=null;
  return jsonb_build_object('actorId',actor,'actorExpiresAt',actor_exp,'expiresAt',envelope->'expiresAt','build',build);
end $$;
alter function language_release_api_private.verify_request(text,text,text) owner to language_release_api_owner;
revoke all on function language_release_api_private.verify_request(text,text,text) from public,anon,authenticated,service_role;
grant execute on function language_release_api_private.verify_request(text,text,text) to language_release_api_reader,language_release_api_evidence;

create function public.admin_language_release_read(payload text,proof text) returns jsonb
language plpgsql volatile security definer set search_path=pg_catalog set lock_timeout='3s' as $$
declare context jsonb; request jsonb; operation text; target_scope text; result jsonb; source jsonb; saved jsonb;
  base jsonb; review jsonb; retained bytea; digest text;
begin
  context:=language_release_api_private.verify_request(payload,proof,'read');
  request:=(payload::jsonb)->'request'; operation:=request->>'operation'; target_scope:=request->>'scope';
  if operation='state' and language_private.exact_keys(request,array['operation','scope']) then
    select value into result from language_release_private.heads where scope=target_scope;
  elsif operation='context' and language_private.exact_keys(request,array['operation','scope','requestId']) and
    language_private.uuid_ok(request->'requestId') then
    select jsonb_build_object('build',context->'build','actorId',context->'actorId','actorExpiresAt',context->'actorExpiresAt',
      'head',h.value,'receipt',(select r.receipt from language_release_private.receipts r
        where r.scope=target_scope and r.actor_id=(context->>'actorId')::uuid and r.request_id=(request->>'requestId')::uuid))
      into result from language_release_private.heads h where h.scope=target_scope;
  elsif operation='source' and language_private.exact_keys(request,array['operation','scope','draftId','revision']) and
    language_private.uuid_ok(request->'draftId') and
    jsonb_typeof(request->'revision')='number' and (request->>'revision')::numeric between 1 and 9007199254740989 and
    trunc((request->>'revision')::numeric)=(request->>'revision')::numeric then
    source:=language_release_private.lock_source(target_scope,(request->>'draftId')::uuid,(request->>'revision')::bigint);
    saved:=source->'saved'; base:=saved->'draft'->'base'; review:=saved->'revision'->'reviewEvidence';
    digest:=language_private.digest(jsonb_build_object('catalog',base->>'catalogHash','mapping',base->>'mappingHash',
      'locale',base->>'locale','cells',coalesce((select jsonb_object_agg(cell->>'id'||':'||(cell->>'field'),cell->'value')
        from jsonb_array_elements(saved->'cells') cell),'{}'::jsonb)));
    select e.body into retained from language_release_private.evidence e
      join language_release_private.evidence_bindings b on b.scope=e.scope and b.sha256=e.sha256
      where e.scope=target_scope and e.sha256=review->'review'->>'evidenceHash'
        and b.draft_id=(saved->'draft'->>'draftId')::uuid and b.reviewed_revision=(review->>'reviewedRevision')::bigint
        and b.snapshot_hash=review->>'snapshotHash' and b.actor_id=(review->>'recordedBy')::uuid;
    result:=source||jsonb_build_object('snapshotDigest',digest,'evidence',case when retained is null then null else
      jsonb_build_object('sha256',encode(sha256(retained),'hex'),'bytes',octet_length(retained),
        'bodyBase64',replace(encode(retained,'base64'),E'\n','')) end);
  elsif operation='artifact' and language_private.exact_keys(request,array['operation','scope','sha256']) and
    length(request->>'sha256')=64 and request->>'sha256' ~ '^[a-f0-9]{64}$' then
    select artifact into result from language_release_private.artifacts where scope=target_scope and sha256=request->>'sha256';
    result:=coalesce(result,'null'::jsonb);
  else raise sqlstate 'PT400' using message='INVALID_REQUEST';
  end if;
  if result is null then raise sqlstate 'PT503' using message='RELEASE_UNAVAILABLE'; end if;
  if extract(epoch from clock_timestamp())>=(context->>'expiresAt')::numeric then
    raise sqlstate 'PT401' using message='SESSION_EXPIRED';
  end if;
  return result;
exception
  when sqlstate 'PT400' or sqlstate 'PT401' or sqlstate 'PT403' or sqlstate 'PT409' then raise;
  when invalid_text_representation or numeric_value_out_of_range or invalid_parameter_value or datatype_mismatch then
    raise sqlstate 'PT400' using message='INVALID_REQUEST';
  when others then raise sqlstate 'PT503' using message='RELEASE_UNAVAILABLE';
end $$;
alter function public.admin_language_release_read(text,text) owner to language_release_api_reader;
revoke all on function public.admin_language_release_read(text,text) from public,anon,authenticated,service_role;
grant execute on function public.admin_language_release_read(text,text) to authenticated;

create function public.admin_language_release_evidence(payload text,proof text) returns jsonb
language plpgsql volatile security definer set search_path=pg_catalog set lock_timeout='3s' as $$
<<c02_evidence>>
declare context jsonb; request jsonb; target_scope text; actor uuid; body bytea; digest text; prior record;
  source jsonb; saved jsonb; base jsonb; snapshot_hash text; replayed boolean:=false; result jsonb;
begin
  context:=language_release_api_private.verify_request(payload,proof,'evidence'); request:=(payload::jsonb)->'request';
  target_scope:=request->>'scope'; actor:=(context->>'actorId')::uuid;
  if (language_private.exact_keys(request,array['scope','requestId','draftId','reviewedRevision','snapshotHash','sha256','bodyBase64']) and
    language_private.uuid_ok(request->'requestId') and language_private.uuid_ok(request->'draftId') and
    jsonb_typeof(request->'bodyBase64')='string' and length(request->>'bodyBase64') between 4 and 13981016 and
    jsonb_typeof(request->'reviewedRevision')='number' and (request->>'reviewedRevision')::numeric between 1 and 9007199254740989 and
    trunc((request->>'reviewedRevision')::numeric)=(request->>'reviewedRevision')::numeric and
    length(request->>'snapshotHash')=64 and request->>'snapshotHash' ~ '^[a-f0-9]{64}$' and
    length(request->>'sha256')=64 and request->>'sha256' ~ '^[a-f0-9]{64}$') is not true then
    raise sqlstate 'PT400' using message='INVALID_REQUEST';
  end if;
  body:=decode(request->>'bodyBase64','base64'); digest:=encode(sha256(body),'hex');
  if octet_length(body) not between 1 and 10485760 or replace(encode(body,'base64'),E'\n','')<>request->>'bodyBase64' then
    raise sqlstate 'PT400' using message='INVALID_REQUEST';
  end if;
  if digest<>request->>'sha256' then raise sqlstate 'PT409' using message='EVIDENCE_UNAVAILABLE'; end if;
  -- Same lock order as commit: profile, scope, key, head, registry, draft.
  perform value from language_release_private.heads where scope=target_scope for update;
  if not found then raise sqlstate 'PT503' using message='RELEASE_UNAVAILABLE'; end if;
  select b.* into prior from language_release_private.evidence_bindings b where b.scope=target_scope
    and b.actor_id=actor and b.request_id=(request->>'requestId')::uuid;
  if found then
    if prior.sha256<>digest or prior.draft_id<>(request->>'draftId')::uuid or
      prior.reviewed_revision<>(request->>'reviewedRevision')::bigint or prior.snapshot_hash<>request->>'snapshotHash' then
      raise sqlstate 'PT409' using message='IDEMPOTENCY_CONFLICT';
    end if;
    replayed:=true;
  else
    source:=language_release_private.lock_source(target_scope,(request->>'draftId')::uuid,(request->>'reviewedRevision')::bigint);
    saved:=source->'saved'; base:=saved->'draft'->'base';
    snapshot_hash:=language_private.digest(jsonb_build_object('catalog',base->>'catalogHash','mapping',base->>'mappingHash',
      'locale',base->>'locale','cells',coalesce((select jsonb_object_agg(cell->>'id'||':'||(cell->>'field'),cell->'value')
        from jsonb_array_elements(saved->'cells') cell),'{}'::jsonb)));
    if (saved->'draft'->'revision'=request->'reviewedRevision' and saved->'revision'->'revision'=request->'reviewedRevision' and
      saved->'draft'->>'state'='submitted' and saved->'revision'->>'state'='submitted' and
      saved->'revision'->'reviewEvidenceId'='null'::jsonb and saved->'draft'->'sourceCurrent'='true'::jsonb and
      source->'catalog'->'current'='true'::jsonb) is not true then
      raise sqlstate 'PT409' using message='APPROVAL_REQUIRED';
    end if;
    if snapshot_hash is distinct from request->>'snapshotHash' or snapshot_hash is distinct from saved->'revision'->>'snapshotHash' then
      raise sqlstate 'PT409' using message='SNAPSHOT_MISMATCH';
    end if;
    insert into language_release_private.evidence(scope,sha256,body,created_by) values(target_scope,digest,body,actor)
      on conflict(scope,sha256) do nothing;
    insert into language_release_private.evidence_bindings(scope,sha256,draft_id,reviewed_revision,snapshot_hash,actor_id,request_id)
      values(target_scope,digest,(request->>'draftId')::uuid,(request->>'reviewedRevision')::bigint,snapshot_hash,actor,(request->>'requestId')::uuid);
  end if;
  if not exists(select 1 from language_release_private.evidence e where e.scope=target_scope and e.sha256=digest and e.body=c02_evidence.body) then
    raise sqlstate 'PT409' using message='EVIDENCE_UNAVAILABLE';
  end if;
  result:=jsonb_build_object('sha256',digest,'bytes',octet_length(body),'replayed',replayed);
  if extract(epoch from clock_timestamp())>=(context->>'expiresAt')::numeric then raise sqlstate 'PT401' using message='SESSION_EXPIRED'; end if;
  return result;
exception
  when sqlstate 'PT400' or sqlstate 'PT401' or sqlstate 'PT403' or sqlstate 'PT409' then raise;
  when invalid_text_representation or numeric_value_out_of_range or invalid_parameter_value or datatype_mismatch then
    raise sqlstate 'PT400' using message='INVALID_REQUEST';
  when others then raise sqlstate 'PT503' using message='RELEASE_UNAVAILABLE';
end $$;
alter function public.admin_language_release_evidence(text,text) owner to language_release_api_evidence;
revoke all on function public.admin_language_release_evidence(text,text) from public,anon,authenticated,service_role;
grant execute on function public.admin_language_release_evidence(text,text) to authenticated;
commit;

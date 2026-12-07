-- Disabled C02 candidate, NOT a migration/deployment. Install only after separate review.
-- Requires the existing draft/release candidates and pgcrypto already in extensions.
-- No keys, enabled rows, LOGIN roles, generic SQL, or project JWT credentials are created.
begin;
do $$ begin
  if to_regprocedure('extensions.hmac(bytea,bytea,text)') is null or
     to_regprocedure('language_release_private.lock_source(text,uuid,bigint)') is null then
    raise exception 'C02_API_PREREQUISITES_REQUIRED';
  end if;
end $$;

create role language_release_api_owner nologin inherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant language_release_executor to language_release_api_owner;
grant usage on schema auth,extensions to language_release_api_owner;
grant execute on function auth.jwt(),extensions.hmac(bytea,bytea,text) to language_release_api_owner;
grant execute on function language_private.exact_keys(jsonb,text[]) to language_release_api_owner;

create schema language_release_api_private;
revoke all on schema language_release_api_private from public,anon,authenticated,service_role,language_release_executor;
grant usage on schema language_release_api_private to language_release_api_owner;
create table language_release_api_private.producer_keys (
  scope text not null references language_release_private.scopes(scope),
  key_id uuid not null,
  secret bytea not null check (octet_length(secret)=32),
  enabled boolean not null default false,
  primary key(scope,key_id)
);
alter table language_release_api_private.producer_keys enable row level security;
revoke all on language_release_api_private.producer_keys from public,anon,authenticated,service_role,language_release_executor;
grant select on language_release_api_private.producer_keys to language_release_api_owner;
-- PostgreSQL requires a column UPDATE privilege for SELECT ... FOR SHARE.
-- No API function updates keys and the role cannot log in or be selected by members.
grant update(enabled) on language_release_api_private.producer_keys to language_release_api_owner;
create policy producer_verifier_only on language_release_api_private.producer_keys for select to language_release_api_owner
  using (scope=current_setting('kurdlove.language_release_scope',true));
create policy producer_lock_only on language_release_api_private.producer_keys for update to language_release_api_owner
  using (scope=current_setting('kurdlove.language_release_scope',true)) with check (false);

create function language_release_api_private.check_source(target_scope text,observed jsonb) returns void
language plpgsql set search_path=pg_catalog as $$
declare current_source jsonb; saved jsonb; base jsonb; review jsonb; digest text; retained bytea;
begin
  if language_private.exact_keys(observed,array['saved','catalog','snapshotDigest','evidence']) is not true then
    raise sqlstate 'PT400' using message='INVALID_REQUEST';
  end if;
  current_source:=language_release_private.lock_source(target_scope,
    (observed->'saved'->'draft'->>'draftId')::uuid,(observed->'saved'->'revision'->>'revision')::bigint);
  if current_source is distinct from jsonb_build_object('saved',observed->'saved','catalog',observed->'catalog') then
    raise sqlstate 'PT409' using message='STALE_SOURCE';
  end if;
  saved:=current_source->'saved'; base:=saved->'draft'->'base'; review:=saved->'revision'->'reviewEvidence';
  if (saved->'draft'->>'state'='approved' and saved->'revision'->>'state'='approved' and
      saved->'draft'->'revision'=saved->'revision'->'revision' and saved->'draft'->'sourceCurrent'='true'::jsonb and
      current_source->'catalog'->'current'='true'::jsonb and jsonb_typeof(review)='object' and
      saved->'revision'->>'reviewEvidenceId'=review->>'id') is not true then
    raise sqlstate 'PT409' using message='APPROVAL_REQUIRED';
  end if;
  digest:=language_private.digest(jsonb_build_object('catalog',base->>'catalogHash','mapping',base->>'mappingHash',
    'locale',base->>'locale','cells',(select jsonb_object_agg(cell->>'id'||':'||(cell->>'field'),cell->'value')
      from jsonb_array_elements(saved->'cells') cell)));
  if (digest=observed->>'snapshotDigest' and digest=saved->'revision'->>'snapshotHash' and
      digest=review->>'snapshotHash') is not true then
    raise sqlstate 'PT409' using message='SNAPSHOT_MISMATCH';
  end if;
  select e.body into retained from language_release_private.evidence e
    join language_release_private.evidence_bindings b on b.scope=e.scope and b.sha256=e.sha256
    where e.scope=target_scope and e.sha256=review->'review'->>'evidenceHash'
      and b.draft_id=(saved->'draft'->>'draftId')::uuid and b.reviewed_revision=(review->>'reviewedRevision')::bigint
      and b.snapshot_hash=review->>'snapshotHash' and b.actor_id=(review->>'recordedBy')::uuid;
  if retained is null or octet_length(retained) not between 1 and 10485760 or
     observed->'evidence' is distinct from jsonb_build_object('sha256',encode(sha256(retained),'hex'),'bytes',octet_length(retained)) or
     encode(sha256(retained),'hex') is distinct from review->'review'->>'evidenceHash' then
    raise sqlstate 'PT409' using message='EVIDENCE_UNAVAILABLE';
  end if;
end $$;

-- The server signature attests to the unchanged JS producer/template validator. This
-- additional check binds persisted bytes to exactly the currently approved cells.
create function language_release_api_private.check_artifact(artifact jsonb,source jsonb,build jsonb) returns void
language plpgsql set search_path=pg_catalog as $$
declare saved jsonb:=source->'saved'; review jsonb:=source->'saved'->'revision'->'reviewEvidence';
  body jsonb; expected_messages jsonb; actual_messages jsonb; count_messages bigint;
begin
  if language_private.exact_keys(artifact,array['scope','body','pin','provenance']) is not true or
     artifact->>'scope' is distinct from build->>'scope' or
     artifact->'provenance' is distinct from jsonb_build_object('draftId',saved->'draft'->'draftId',
       'revision',saved->'revision'->'revision','snapshotHash',saved->'revision'->'snapshotHash',
       'reviewEvidenceId',review->'id','evidenceHash',review->'review'->'evidenceHash',
       'catalogHash',saved->'draft'->'base'->'catalogHash','mappingHash',saved->'draft'->'base'->'mappingHash') then
    raise sqlstate 'PT409' using message='INVALID_RELEASE';
  end if;
  body:=(artifact->>'body')::jsonb;
  if (language_private.exact_keys(body,array['format','sourceHash','appVersion','templateVersion','locale','direction',
      'fallbackLocale','fontId','version','messages']) and body->>'format'='kurdlove.language-pack.v1' and
      body->>'templateVersion'='kurdlove.named-interpolation.v1' and body->'sourceHash'=build->'sourceHash' and
      body->'appVersion'=build->'appVersion' and body->'locale'=build->'locale' and body->'direction'=build->'direction' and
      body->'fallbackLocale'=build->'fallbackLocale' and body->'fontId'=build->'fontId' and
      body->'version'=artifact->'pin'->'version' and
      encode(sha256(convert_to(artifact->>'body','UTF8')),'hex')=artifact->'pin'->>'sha256' and
      octet_length(artifact->>'body')=(artifact->'pin'->>'bytes')::integer) is not true then
    raise sqlstate 'PT409' using message='INVALID_RELEASE';
  end if;
  if exists (select 1 from jsonb_array_elements(saved->'cells') cell
    where cell->>'field'='translation' and (left(cell->>'id',8)='runtime.' and
      source->'catalog'->'entries'->(cell->>'id')->'reviewReady'='true'::jsonb and
      source->'catalog'->'entries'->(cell->>'id')->'reviewOnly'='false'::jsonb and
      source->'catalog'->'entries'->(cell->>'id')->>'reviewClass' in ('general','auth','safety','legal','billing','deletion')) is not true) then
    raise sqlstate 'PT409' using message='REVIEW_NOT_READY';
  end if;
  select jsonb_object_agg(source->'catalog'->'entries'->(cell->>'id')->>'source',cell->'value'),count(*)
    into expected_messages,count_messages from jsonb_array_elements(saved->'cells') cell where cell->>'field'='translation';
  if count_messages<1 or (select count(*) from jsonb_object_keys(expected_messages))<>count_messages or
    exists (select 1 from jsonb_array_elements(body->'messages') item
      where language_private.exact_keys(item,array['source','value']) is not true) then
    raise sqlstate 'PT409' using message='INVALID_RELEASE';
  end if;
  select jsonb_object_agg(item->>'source',item->'value') into actual_messages from jsonb_array_elements(body->'messages') item;
  if jsonb_array_length(body->'messages')<>count_messages or actual_messages is distinct from expected_messages then
    raise sqlstate 'PT409' using message='INVALID_RELEASE';
  end if;
end $$;

create function public.admin_language_release_commit(payload text,proof text) returns jsonb
language plpgsql volatile security definer set search_path=pg_catalog set lock_timeout='3s' as $$
<<c02_commit>>
declare envelope jsonb; preparation jsonb; observed jsonb; command jsonb; writes jsonb; build jsonb;
  actor uuid; claims jsonb; actor_exp numeric; target_scope text; request_id uuid; secret bytea; expected_mac bytea;
  head jsonb; receipt jsonb; artifact jsonb; stored jsonb; item jsonb; next_release jsonb; result jsonb; audit jsonb;
  sequence bigint; intent text; operation text; source_count integer; artifact_count integer; now_epoch numeric;
begin
  actor:=language_private.require_admin(); claims:=auth.jwt(); now_epoch:=extract(epoch from clock_timestamp());
  if jsonb_typeof(claims->'exp') is distinct from 'number' then
    raise sqlstate 'PT401' using message='SESSION_EXPIRED';
  end if;
  actor_exp:=(claims->>'exp')::numeric;
  if actor_exp<=now_epoch then raise sqlstate 'PT401' using message='SESSION_EXPIRED'; end if;
  if payload is null or octet_length(payload) not between 1 and 16777216 or proof is null or
      length(proof)<>64 or proof !~ '^[a-f0-9]{64}$' then
    raise sqlstate 'PT400' using message='INVALID_REQUEST';
  end if;
  envelope:=payload::jsonb; preparation:=envelope->'preparation'; observed:=preparation->'observations'; command:=preparation->'command';
  if (language_private.exact_keys(envelope,array['format','keyId','issuedAt','expiresAt','preparation']) and
      envelope->>'format'='kurdlove.language-release-commit.v1' and
      jsonb_typeof(envelope->'issuedAt')='number' and jsonb_typeof(envelope->'expiresAt')='number' and
      (envelope->>'issuedAt')::numeric<=now_epoch and (envelope->>'issuedAt')::numeric>=now_epoch-60 and
      (envelope->>'expiresAt')::numeric>now_epoch and (envelope->>'expiresAt')::numeric<=(envelope->>'issuedAt')::numeric+60 and
      (envelope->>'expiresAt')::numeric<=actor_exp and observed->>'actorId'=actor::text and
      (observed->>'actorExpiresAt')::numeric=actor_exp) is not true then
    raise sqlstate 'PT403' using message='PRODUCER_REQUIRED';
  end if;
  target_scope:=command->>'scope';
  perform set_config('kurdlove.language_release_scope',target_scope,true);
  build:=language_release_private.lock_scope(target_scope);
  select k.secret into secret from language_release_api_private.producer_keys k
    where k.scope=target_scope and k.key_id=(envelope->>'keyId')::uuid and k.enabled for share;
  if secret is null then raise sqlstate 'PT403' using message='PRODUCER_REQUIRED'; end if;
  expected_mac:=extensions.hmac(convert_to(E'KurdLove/C02/commit/v1\n'||payload,'UTF8'),secret,'sha256');
  -- Double HMAC avoids exposing a prefix comparison of the supplied MAC.
  if extensions.hmac(decode(proof,'hex'),secret,'sha256')<>extensions.hmac(expected_mac,secret,'sha256') then
    raise sqlstate 'PT403' using message='PRODUCER_REQUIRED';
  end if;
  secret:=null;
  if (language_private.exact_keys(preparation,array['format','status','command','intent','observations','proposed','writes']) and
      preparation->>'format'='kurdlove.language-release-preparation.v1' and preparation->>'status'='prepared' and
      language_private.exact_keys(observed,array['build','actorId','actorExpiresAt','head','receipt','artifacts','sources']) and
      observed->'build'=build and jsonb_typeof(observed->'sources')='array' and jsonb_typeof(observed->'artifacts')='array') is not true then
    raise sqlstate 'PT400' using message='INVALID_REQUEST';
  end if;
  intent:=preparation->>'intent'; operation:=command->>'operation'; request_id:=(command->>'requestId')::uuid;
  if (octet_length(intent)<=8192 and intent::jsonb=command and command->>'format'='kurdlove.language-release-command.v1' and
      length(btrim(command->>'reason')) between 1 and 1000 and
      (command->>'expectedSequence')::numeric=trunc((command->>'expectedSequence')::numeric) and
      (command->>'expectedSequence')::numeric between 0 and 9007199254740989 and
      language_private.exact_keys(command,array['format','requestId','scope','expectedSequence','reason','operation'] ||
        case operation when 'activate' then array['draftId','revision'] when 'rollback' then array['targetSha256']
          when 'bundled' then array[]::text[] else null end)) is not true then
    raise sqlstate 'PT400' using message='INVALID_REQUEST';
  end if;
  select value into head from language_release_private.heads where scope=target_scope for update;
  if head is null then raise sqlstate 'PT409' using message='INVALID_RELEASE'; end if;
  select r.receipt into receipt from language_release_private.receipts r
    where r.scope=target_scope and r.actor_id=actor and r.request_id=c02_commit.request_id;
  -- An uncertain previous command is reconciled only after fresh identity, key and scope checks.
  if receipt is not null then
    if receipt->>'intent' is distinct from intent then raise sqlstate 'PT409' using message='IDEMPOTENCY_CONFLICT'; end if;
    if (receipt->'result'->>'sequence')::bigint>(head->>'sequence')::bigint then
      raise sqlstate 'PT409' using message='INVALID_RELEASE';
    end if;
    if least(actor_exp,(envelope->>'expiresAt')::numeric)<=extract(epoch from clock_timestamp()) then
      raise sqlstate 'PT401' using message='SESSION_EXPIRED';
    end if;
    return jsonb_build_object('replayed',true,'result',receipt->'result','head',head);
  end if;
  if observed->'receipt' is distinct from 'null'::jsonb or observed->'head' is distinct from head or
      (command->>'expectedSequence')::bigint is distinct from (head->>'sequence')::bigint or
      preparation->'proposed'->'replayed' is distinct from 'false'::jsonb then
    raise sqlstate 'PT409' using message='RELEASE_CONFLICT';
  end if;
  writes:=preparation->'writes'; artifact:=writes->'artifact'; source_count:=jsonb_array_length(observed->'sources');
  artifact_count:=jsonb_array_length(observed->'artifacts'); sequence:=(head->>'sequence')::bigint+1;
  if language_private.exact_keys(writes,array['artifact','audit','head','receipt']) is not true or
      source_count>2 or artifact_count>1 then raise sqlstate 'PT400' using message='INVALID_REQUEST'; end if;
  for item in select value from jsonb_array_elements(observed->'sources') loop
    perform language_release_api_private.check_source(target_scope,item);
  end loop;
  for item in select value from jsonb_array_elements(observed->'artifacts') loop
    select a.artifact into stored from language_release_private.artifacts a
      where a.scope=target_scope and a.sha256=item->>'sha256';
    if stored is null or stored is distinct from item->'artifact' then
      raise sqlstate 'PT409' using message='INVALID_RELEASE';
    end if;
  end loop;
  if operation='bundled' then
    if artifact is distinct from 'null'::jsonb or source_count<>0 or artifact_count<>0 then
      raise sqlstate 'PT409' using message='INVALID_RELEASE';
    end if;
    if head->'release'->'active'='null'::jsonb then raise sqlstate 'PT409' using message='NO_CHANGE'; end if;
    next_release:=jsonb_build_object('scope',target_scope,'active',null,'fallback',null);
  else
    perform language_release_api_private.check_artifact(artifact,observed->'sources'->0,build);
    if operation='activate' then
      if (artifact->'pin'->>'version')::bigint<>sequence or artifact->'provenance'->'draftId' is distinct from command->'draftId' or
          artifact->'provenance'->'revision' is distinct from command->'revision' then
        raise sqlstate 'PT409' using message='INVALID_RELEASE';
      end if;
      if head->'release'->'active'<>'null'::jsonb then
        if source_count<>2 or artifact_count<>1 or stored->'pin' is distinct from head->'release'->'active' then
          raise sqlstate 'PT409' using message='INVALID_RELEASE';
        end if;
        perform language_release_api_private.check_artifact(stored,observed->'sources'->1,build);
        if stored->'provenance'->'draftId'=artifact->'provenance'->'draftId' and
            stored->'provenance'->'revision'=artifact->'provenance'->'revision' then
          raise sqlstate 'PT409' using message='NO_CHANGE';
        end if;
      elsif source_count<>1 or artifact_count<>0 then raise sqlstate 'PT409' using message='INVALID_RELEASE'; end if;
      next_release:=jsonb_build_object('scope',target_scope,'active',artifact->'pin','fallback',head->'release'->'active');
    elsif operation='rollback' then
      if source_count<>1 or artifact_count<>1 or head->'release'->'fallback'->>'sha256' is distinct from command->>'targetSha256' or
          stored is distinct from artifact or artifact->'pin' is distinct from head->'release'->'fallback' then
        raise sqlstate 'PT409' using message='INVALID_RELEASE';
      end if;
      next_release:=jsonb_build_object('scope',target_scope,'active',artifact->'pin','fallback',null);
    else raise sqlstate 'PT400' using message='INVALID_REQUEST'; end if;
  end if;
  result:=jsonb_build_object('sequence',sequence,'release',next_release);
  audit:=jsonb_build_object('requestId',request_id,'actorId',actor,'scope',target_scope,'sequence',sequence,
    'operation',operation,'reason',command->>'reason','previous',head->'release','next',next_release,
    'provenance',coalesce(artifact->'provenance','null'::jsonb));
  if writes->'head' is distinct from result or writes->'audit' is distinct from audit or
      writes->'receipt' is distinct from jsonb_build_object('intent',intent,'result',result) or
      preparation->'proposed' is distinct from jsonb_build_object('replayed',false,'result',result,'head',result) then
    raise sqlstate 'PT409' using message='INVALID_RELEASE';
  end if;
  if artifact<>'null'::jsonb then
    insert into language_release_private.artifacts(scope,sha256,artifact) values(target_scope,artifact->'pin'->>'sha256',artifact)
      on conflict(scope,sha256) do nothing;
    select a.artifact into stored from language_release_private.artifacts a
      where a.scope=target_scope and a.sha256=c02_commit.artifact->'pin'->>'sha256';
    if stored is distinct from artifact then raise sqlstate 'PT409' using message='INVALID_RELEASE'; end if;
  end if;
  insert into language_release_private.audit(scope,sequence,actor_id,request_id,event) values(target_scope,sequence,actor,request_id,audit);
  update language_release_private.heads set value=result where scope=target_scope;
  insert into language_release_private.receipts(scope,actor_id,request_id,sequence,receipt)
    values(target_scope,actor,request_id,sequence,jsonb_build_object('intent',intent,'result',result));
  if least(actor_exp,(envelope->>'expiresAt')::numeric)<=extract(epoch from clock_timestamp()) then
    raise sqlstate 'PT401' using message='SESSION_EXPIRED';
  end if;
  return jsonb_build_object('replayed',false,'result',result,'head',result);
exception
  when sqlstate 'PT400' or sqlstate 'PT401' or sqlstate 'PT403' or sqlstate 'PT409' then raise;
  when invalid_text_representation or numeric_value_out_of_range or invalid_parameter_value then
    raise sqlstate 'PT400' using message='INVALID_REQUEST';
  when others then raise sqlstate 'PT503' using message='RELEASE_UNAVAILABLE';
end $$;

revoke all on all functions in schema language_release_api_private from public,anon,authenticated,service_role,language_release_executor;
grant execute on all functions in schema language_release_api_private to language_release_api_owner;
alter function public.admin_language_release_commit(text,text) owner to language_release_api_owner;
revoke all on function public.admin_language_release_commit(text,text) from public,anon,authenticated,service_role,language_release_executor;
grant execute on function public.admin_language_release_commit(text,text) to authenticated;
commit;

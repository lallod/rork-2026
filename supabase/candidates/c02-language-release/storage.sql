-- Additive, disabled C02 candidate only. Not a migration or a public RPC.
begin;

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
commit;

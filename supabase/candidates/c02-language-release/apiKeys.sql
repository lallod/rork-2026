-- Private maintenance candidate, not a migration or an exposed RPC.
-- Install before provisioning any producer key. No keys, grants or activation.
begin;
do $$ begin
  if current_user <> 'postgres' or current_database() <> 'postgres' or
     current_setting('kurdlove.c02.target_ref',true) is distinct from 'jajzwkfwuoxkvisvznet' or
     to_regclass('language_release_api_private.producer_keys') is null then
    raise exception 'C02_KEY_INSTALL_PREREQUISITES_REQUIRED';
  end if;
  if exists(select 1 from language_release_api_private.producer_keys) then
    raise exception 'C02_EXISTING_KEYS_REQUIRE_SEPARATE_REVIEW';
  end if;
end $$;

alter table language_release_api_private.producer_keys
  add column lifecycle text not null default 'staged' check(lifecycle in ('staged','active','revoked')),
  add column created_at timestamptz not null default clock_timestamp(),
  add column activated_at timestamptz,
  add column revoked_at timestamptz,
  add column fingerprint text not null check(fingerprint ~ '^[a-f0-9]{64}$'),
  add constraint producer_key_material_consistent check(lifecycle='revoked' or fingerprint=encode(sha256(secret),'hex')),
  add constraint producer_key_state_consistent check (
    (lifecycle='staged' and not enabled and activated_at is null and revoked_at is null) or
    (lifecycle='active' and enabled and activated_at is not null and revoked_at is null) or
    (lifecycle='revoked' and not enabled and revoked_at is not null and secret=decode(repeat('00',32),'hex'))
  );
create unique index producer_one_active_key on language_release_api_private.producer_keys(scope) where enabled;
create unique index producer_unique_material on language_release_api_private.producer_keys(fingerprint);

create table language_release_api_private.key_events (
  scope text not null references language_release_private.scopes(scope),
  request_id uuid not null,
  intent jsonb not null,
  receipt jsonb not null,
  recorded_by name not null default current_user,
  recorded_at timestamptz not null default clock_timestamp(),
  primary key(scope,request_id)
);
alter table language_release_api_private.key_events enable row level security;
revoke all on language_release_api_private.key_events from public,anon,authenticated,service_role,
  language_release_executor,language_release_api_owner,language_release_api_reader,language_release_api_evidence;

create function language_release_api_private.immutable_key_event() returns trigger
language plpgsql set search_path=pg_catalog as $$ begin
  raise exception 'C02_KEY_HISTORY_IMMUTABLE';
end $$;
revoke all on function language_release_api_private.immutable_key_event() from public,anon,authenticated,service_role;
create trigger key_event_immutable before update or delete or truncate on language_release_api_private.key_events
for each statement execute function language_release_api_private.immutable_key_event();

create function language_release_api_private.manage_key(
  target_scope text, request_id uuid, operation text, key_id uuid,
  expected_active_id uuid, reason_code text, key_bytes bytea default null
) returns jsonb
language plpgsql volatile security invoker set search_path=pg_catalog set lock_timeout='3s' as $$
declare active_id uuid; saved record; key_state text; intent jsonb; result jsonb; stamp timestamptz;
begin
  if current_user <> 'postgres' or current_database() <> 'postgres' or
     current_setting('kurdlove.c02.target_ref',true) is distinct from 'jajzwkfwuoxkvisvznet' then
    raise sqlstate 'PT403' using message='KEY_MAINTENANCE_DENIED';
  end if;
  if (target_scope ~ '^[a-f0-9]{64}$' and request_id is not null and key_id is not null and
      request_id <> '00000000-0000-0000-0000-000000000000'::uuid and
      key_id <> '00000000-0000-0000-0000-000000000000'::uuid and
      operation in ('stage','activate','revoke') and reason_code ~ '^[A-Z][A-Z0-9_]{2,63}$' and
      ((operation='stage' and octet_length(key_bytes)=32 and key_bytes<>decode(repeat('00',32),'hex')) or
       (operation<>'stage' and key_bytes is null))) is not true then
    raise sqlstate 'PT400' using message='INVALID_KEY_OPERATION';
  end if;
  -- Same scope lock as the verifier: admitted requests finish before cutover,
  -- while new requests wait and then see the replacement/revocation.
  perform 1 from language_release_private.scopes s where s.scope=target_scope for update;
  if not found then raise sqlstate 'PT409' using message='KEY_SCOPE_UNAVAILABLE'; end if;
  intent:=jsonb_build_object('operation',operation,'keyId',key_id,'expectedActiveId',expected_active_id,
    'reasonCode',reason_code,'secretSha256',case when operation='stage' then encode(sha256(key_bytes),'hex') else null end);
  select e.intent,e.receipt into saved from language_release_api_private.key_events e
    where e.scope=target_scope and e.request_id=manage_key.request_id;
  if found then
    if saved.intent is distinct from intent then raise sqlstate 'PT409' using message='KEY_REQUEST_CONFLICT'; end if;
    return saved.receipt;
  end if;
  select k.key_id into active_id from language_release_api_private.producer_keys k
    where k.scope=target_scope and k.enabled;
  if active_id is distinct from expected_active_id then
    raise sqlstate 'PT409' using message='KEY_STATE_CHANGED';
  end if;
  select k.lifecycle into key_state from language_release_api_private.producer_keys k
    where k.scope=target_scope and k.key_id=manage_key.key_id for update;
  stamp:=clock_timestamp();
  if operation='stage' then
    if found then raise sqlstate 'PT409' using message='KEY_ID_ALREADY_USED'; end if;
    if exists(select 1 from language_release_api_private.producer_keys k where k.fingerprint=encode(sha256(key_bytes),'hex')) then
      raise sqlstate 'PT409' using message='KEY_MATERIAL_ALREADY_USED';
    end if;
    insert into language_release_api_private.producer_keys(scope,key_id,secret,enabled,lifecycle,created_at,fingerprint)
      values(target_scope,key_id,key_bytes,false,'staged',stamp,encode(sha256(key_bytes),'hex'));
  elsif operation='activate' then
    if key_state is distinct from 'staged' then raise sqlstate 'PT409' using message='KEY_NOT_STAGED'; end if;
    update language_release_api_private.producer_keys k
      set enabled=false,lifecycle='revoked',revoked_at=stamp,secret=decode(repeat('00',32),'hex')
      where k.scope=target_scope and k.key_id=active_id;
    update language_release_api_private.producer_keys k
      set enabled=true,lifecycle='active',activated_at=stamp where k.scope=target_scope and k.key_id=manage_key.key_id;
  else
    if key_state is null or key_state='revoked' then raise sqlstate 'PT409' using message='KEY_NOT_REVOCABLE'; end if;
    update language_release_api_private.producer_keys k
      set enabled=false,lifecycle='revoked',revoked_at=stamp,secret=decode(repeat('00',32),'hex')
      where k.scope=target_scope and k.key_id=manage_key.key_id;
  end if;
  result:=jsonb_build_object('format','kurdlove.language-key-receipt.v1','scope',target_scope,
    'requestId',request_id,'operation',operation,'keyId',key_id,'previousActiveId',active_id,
    'activeId',case when operation='activate' then key_id when operation='revoke' and key_id=active_id then null else active_id end,
    'reasonCode',reason_code,'recordedAt',stamp);
  insert into language_release_api_private.key_events(scope,request_id,intent,receipt) values(target_scope,request_id,intent,result);
  return result;
exception
  when sqlstate 'PT400' or sqlstate 'PT403' or sqlstate 'PT409' then raise;
  when unique_violation then raise sqlstate 'PT409' using message='KEY_STATE_CHANGED';
  when others then raise sqlstate 'PT503' using message='KEY_MAINTENANCE_UNAVAILABLE';
end $$;
revoke all on function language_release_api_private.manage_key(text,uuid,text,uuid,uuid,text,bytea)
  from public,anon,authenticated,service_role,language_release_executor,language_release_api_owner,
  language_release_api_reader,language_release_api_evidence;
commit;

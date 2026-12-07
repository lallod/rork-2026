-- Synthetic transport experiment only. Never install this file in a project.
create role anon nologin;
create role c02_api_actor nologin noinherit;
create role c02_rpc_executor nologin noinherit;
create role authenticator login noinherit;
grant anon, c02_api_actor to authenticator;
revoke create on schema public from public;
create extension pg_net;

create schema c02_probe_private;
revoke all on schema c02_probe_private from public;
grant usage on schema c02_probe_private to c02_rpc_executor;
create table c02_probe_private.policy (
  id boolean primary key check (id),
  enabled boolean not null,
  actor uuid not null
);
insert into c02_probe_private.policy values
  (true, true, '00000000-0000-4000-8000-000000000001');
create table c02_probe_private.head (
  id boolean primary key check (id),
  sequence integer not null check (sequence >= 0),
  value text not null
);
insert into c02_probe_private.head values (true, 0, 'synthetic baseline');
create table c02_probe_private.audit (
  sequence integer primary key,
  actor uuid not null,
  value text not null check (value <> 'C02_FORCE_ABORT')
);
create table c02_probe_private.receipts (
  request_id uuid primary key,
  actor uuid not null,
  expected_sequence integer not null,
  value text not null,
  result jsonb not null
);
grant select on all tables in schema c02_probe_private to c02_rpc_executor;
grant update on c02_probe_private.head to c02_rpc_executor;
grant insert on c02_probe_private.audit, c02_probe_private.receipts to c02_rpc_executor;

create function c02_probe_private.require_actor() returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  allowed c02_probe_private.policy%rowtype;
begin
  select * into allowed from c02_probe_private.policy where id;
  if not coalesce(allowed.enabled, false)
    or claims->>'role' is distinct from 'c02_api_actor'
    or claims->>'sub' is distinct from allowed.actor::text
    or coalesce((claims->>'exp')::numeric, 0) <= extract(epoch from clock_timestamp()) then
    raise exception using errcode = '42501', message = 'C02_PROBE_ACTOR_DENIED';
  end if;
  return allowed.actor;
end $$;
revoke all on function c02_probe_private.require_actor() from public;
grant execute on function c02_probe_private.require_actor() to c02_rpc_executor;

create function public.c02_probe_read() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform c02_probe_private.require_actor();
  return (select jsonb_build_object('sequence', sequence, 'value', value)
    from c02_probe_private.head where id);
end $$;
alter function public.c02_probe_read() owner to c02_rpc_executor;
revoke all on function public.c02_probe_read() from public;
grant execute on function public.c02_probe_read() to c02_api_actor;

create function public.c02_probe_commit(
  request_id uuid, expected_sequence integer, value text
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  actor_id uuid;
  current_head c02_probe_private.head%rowtype;
  previous c02_probe_private.receipts%rowtype;
  result jsonb;
begin
  actor_id := c02_probe_private.require_actor();
  if request_id is null or expected_sequence is null or expected_sequence < 0
    or value is null or length(value) > 512 then
    raise exception using errcode = '22023', message = 'C02_PROBE_INVALID_REQUEST';
  end if;
  select * into current_head from c02_probe_private.head where id for update;
  select * into previous from c02_probe_private.receipts r
    where r.request_id = c02_probe_commit.request_id;
  if found then
    if previous.actor <> actor_id or previous.expected_sequence <> c02_probe_commit.expected_sequence
      or previous.value <> c02_probe_commit.value then
      raise exception using errcode = 'PT409', message = 'C02_PROBE_REQUEST_CONFLICT';
    end if;
    return previous.result;
  end if;
  if current_head.sequence <> expected_sequence then
    raise exception using errcode = 'PT409', message = 'C02_PROBE_STALE_HEAD';
  end if;
  result := jsonb_build_object('sequence', current_head.sequence + 1, 'value', value);
  update c02_probe_private.head h set sequence = current_head.sequence + 1,
    value = c02_probe_commit.value where id;
  insert into c02_probe_private.audit values (current_head.sequence + 1, actor_id, value);
  insert into c02_probe_private.receipts values
    (request_id, actor_id, expected_sequence, value, result);
  return result;
end $$;
alter function public.c02_probe_commit(uuid, integer, text) owner to c02_rpc_executor;
revoke all on function public.c02_probe_commit(uuid, integer, text) from public;
grant execute on function public.c02_probe_commit(uuid, integer, text) to c02_api_actor;

-- Inactive additive delivery projection. No client grants, login, route or scope activation.
begin;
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
commit;

-- Candidate only. Provisioning needs separate scoped approval after the disabled upgrade.
-- Passwords and LOGIN are deliberately absent. No existing role is altered or reused.
begin;
set local search_path=pg_catalog;
set local lock_timeout='3s';
set local statement_timeout='12s';
do $$ begin
 if current_database()<>'postgres' or current_user<>'postgres'
   or current_setting('kurdlove.c02.target_ref',true) is distinct from 'jajzwkfwuoxkvisvznet'
   or current_setting('kurdlove.c02.connection_provision_approved',true) is distinct from 'true' then
   raise exception 'C02_SCOPED_CONNECTION_APPROVAL_REQUIRED'; end if;
 if to_regnamespace('language_release_private') is null or to_regnamespace('language_delivery_private') is null then
   raise exception 'C02_DISABLED_UPGRADE_REQUIRED'; end if;
 if (select count(*) from pg_roles where rolname in ('language_release_executor','language_delivery_reader')
   and not rolcanlogin and not rolsuper and not rolinherit and not rolcreaterole and not rolcreatedb
   and not rolreplication and not rolbypassrls)<>2 then raise exception 'C02_EXECUTOR_ROLE_MISMATCH'; end if;
 if exists(select 1 from pg_roles where rolname in ('language_release_connection','language_delivery_connection')) then
   raise exception 'C02_CONNECTION_ROLE_ALREADY_EXISTS'; end if;
 if exists(select 1 from language_private.registry where draft_enabled)
   or exists(select 1 from language_release_private.scopes where enabled) then
   raise exception 'C02_GATES_MUST_REMAIN_CLOSED'; end if;
end $$;
create role language_release_connection nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls connection limit 4;
create role language_delivery_connection nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls connection limit 4;
grant language_release_executor to language_release_connection;
grant language_delivery_reader to language_delivery_connection;
commit;

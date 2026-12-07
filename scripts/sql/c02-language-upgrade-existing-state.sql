-- Exclude only reviewed upgrade objects; preserve all other schema/role fingerprints.
with namespaces as (
 select oid from pg_namespace where nspname !~ '^pg_' and nspname not in
 ('information_schema','language_private','language_release_private','language_delivery_private')
), relations as (select oid from pg_class where relnamespace in (select oid from namespaces)), objects as (
 select 'namespace' kind,to_jsonb(n)::text value from pg_namespace n where oid in (select oid from namespaces)
 union all select 'relation',jsonb_build_object('oid',oid,'name',relname,'namespace',relnamespace,'owner',relowner,
 'kind',relkind,'persistence',relpersistence,'acl',relacl,'rls',relrowsecurity,'forceRls',relforcerowsecurity,
 'options',reloptions,'partition',relpartbound)::text from pg_class where oid in (select oid from relations)
 union all select 'attribute',to_jsonb(a)::text from pg_attribute a where attrelid in (select oid from relations) and attnum>0
 union all select 'default',to_jsonb(d)::text from pg_attrdef d where adrelid in (select oid from relations)
 union all select 'constraint',to_jsonb(c)::text from pg_constraint c where connamespace in (select oid from namespaces)
 union all select 'index',to_jsonb(i)::text from pg_index i where indrelid in (select oid from relations)
 union all select 'trigger',to_jsonb(t)::text from pg_trigger t where tgrelid in (select oid from relations)
   and not (tgisinternal and exists(select 1 from pg_constraint c join pg_namespace n on n.oid=c.connamespace
     where c.oid=t.tgconstraint and n.nspname in ('language_release_private','language_delivery_private')))
 union all select 'policy',to_jsonb(p)::text from pg_policy p where polrelid in (select oid from relations)
 union all select 'rewrite',to_jsonb(r)::text from pg_rewrite r where ev_class in (select oid from relations)
 union all select 'function',to_jsonb(p)::text from pg_proc p where pronamespace in (select oid from namespaces)
   and not (pronamespace='public'::regnamespace and proname in ('admin_language_draft_command','admin_language_draft_read'))
 union all select 'type',to_jsonb(t)::text from pg_type t where typnamespace in (select oid from namespaces)
 union all select 'enum',to_jsonb(e)::text from pg_enum e join pg_type t on t.oid=e.enumtypid where t.typnamespace in (select oid from namespaces)
 union all select 'default_acl',to_jsonb(a)::text from pg_default_acl a
 union all select 'event_trigger',to_jsonb(e)::text from pg_event_trigger e
 union all select 'extension',to_jsonb(e)::text from pg_extension e
 union all select 'role',to_jsonb(r)::text from pg_roles r where rolname not in ('language_release_executor','language_delivery_reader')
 -- Every membership involving a new role is checked exactly in release-state.sql.
 union all select 'role_membership',to_jsonb(m)::text from pg_auth_members m
   where not (m.roleid in (select oid from pg_roles where rolname in ('language_release_executor','language_delivery_reader'))
     or m.member in (select oid from pg_roles where rolname in ('language_release_executor','language_delivery_reader')))
)
select kind,count(*)::int as count,encode(sha256(convert_to(string_agg(value,E'\n' order by value collate "C"),'UTF8')),'hex') as sha256
from objects group by kind order by kind;

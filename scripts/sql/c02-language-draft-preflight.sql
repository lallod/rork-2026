with scoped_tables as (
  select c.oid,c.relname as name,c.relrowsecurity as rls,c.relforcerowsecurity as force_rls
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relname in ('profiles','admin_actions')
), scoped_triggers as (
  select t.tgname as name,t.tgrelid::regclass::text as relation,t.tgenabled as enabled,
    pg_get_triggerdef(t.oid) as definition,t.tgfoid
  from pg_trigger t where t.tgrelid in (select oid from scoped_tables) and not t.tgisinternal
), scoped_functions as (
  select p.oid,p.proname,n.nspname,p.oid::regprocedure::text as signature,
    pg_get_functiondef(p.oid) as definition,pg_get_userbyid(p.proowner) as owner,
    p.prosecdef as security_definer,p.proconfig as settings
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where (n.nspname='auth' and p.proname in ('uid','jwt'))
    or (n.nspname='public' and p.proname in ('is_active_admin_profile','guard_admin_action_active_admin'))
    or p.oid in (select tgfoid from scoped_triggers)
)
select jsonb_build_object(
  'identity',jsonb_build_object('database',current_database(),'role',current_user,
    'readOnly',current_setting('transaction_read_only'),'version',current_setting('server_version'),
    'projectRef',current_setting('app.settings.project_ref',true)),
  'collisions',jsonb_build_object(
    'privateSchema',exists(select 1 from pg_namespace where nspname='language_private'),
    'rpcNames',(select coalesce(jsonb_agg(p.oid::regprocedure::text),'[]'::jsonb) from pg_proc p
      join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'
      and p.proname in ('admin_language_draft_command','admin_language_draft_read'))),
  'roles',(select jsonb_agg(jsonb_build_object('name',rolname,'superuser',rolsuper,'bypassRls',rolbypassrls) order by rolname)
    from pg_roles where rolname in ('anon','authenticated','service_role','authenticator')),
  'builtins',jsonb_build_object('uuid',to_regprocedure('pg_catalog.gen_random_uuid()') is not null,
    'sha256',to_regprocedure('pg_catalog.sha256(bytea)') is not null),
  'tables',(select jsonb_agg(to_jsonb(t)-'oid' order by name) from scoped_tables t),
  'columns',(select jsonb_agg(jsonb_build_object('table',t.name,'name',a.attname,
    'type',format_type(a.atttypid,a.atttypmod),'nullable',not a.attnotnull,
    'default',pg_get_expr(d.adbin,d.adrelid)) order by t.name,a.attnum)
    from scoped_tables t join pg_attribute a on a.attrelid=t.oid and a.attnum>0 and not a.attisdropped
    left join pg_attrdef d on d.adrelid=t.oid and d.adnum=a.attnum),
  'constraints',(select jsonb_agg(jsonb_build_object('table',t.name,'name',c.conname,
    'definition',pg_get_constraintdef(c.oid)) order by t.name,c.conname)
    from scoped_tables t join pg_constraint c on c.conrelid=t.oid),
  'triggers',(select jsonb_agg(to_jsonb(t)-'tgfoid' order by relation,name) from scoped_triggers t),
  'functions',(select jsonb_agg(to_jsonb(f)-'oid' order by signature) from scoped_functions f),
  'enums',(select jsonb_agg(jsonb_build_object('type',t.typname,'value',e.enumlabel) order by t.typname,e.enumsortorder)
    from pg_type t join pg_namespace n on n.oid=t.typnamespace join pg_enum e on e.enumtypid=t.oid
    where n.nspname='public' and t.typname in ('user_role','profile_status')),
  'eventTriggers',(select coalesce(jsonb_agg(jsonb_build_object('name',e.evtname,'event',e.evtevent,
    'enabled',e.evtenabled,'tags',e.evttags,'function',e.evtfoid::regprocedure::text,
    'definition',pg_get_functiondef(e.evtfoid)) order by e.evtname),'[]'::jsonb) from pg_event_trigger e),
  'defaultGrants',(select coalesce(jsonb_agg(jsonb_build_object('owner',pg_get_userbyid(d.defaclrole),
    'schema',coalesce(n.nspname,'*'),'objectType',d.defaclobjtype,'acl',d.defaclacl::text)
    order by d.defaclrole,d.defaclnamespace,d.defaclobjtype),'[]'::jsonb)
    from pg_default_acl d left join pg_namespace n on n.oid=d.defaclnamespace
    where d.defaclrole=(select oid from pg_roles where rolname=current_user)),
  'postgrestSettings',(select coalesce(jsonb_agg(jsonb_build_object('role',coalesce(r.rolname,'*'),'setting',v.setting)
    order by r.rolname,v.setting),'[]'::jsonb) from pg_db_role_setting s
    left join pg_roles r on r.oid=s.setrole cross join lateral unnest(s.setconfig) v(setting)
    where split_part(v.setting,'=',1) in ('pgrst.db_schemas','pgrst.db_extra_search_path',
      'pgrst.db_hoisted_tx_settings','statement_timeout','lock_timeout')),
  'adminReadiness',(select jsonb_build_object('activeSuperAdmins',count(*),
    'withVerifiedMfa',count(*) filter(where exists(select 1 from auth.mfa_factors f where f.user_id=p.user_id and f.status='verified')))
    from public.profiles p where p.role='super_admin' and p.status='active' and p.deleted_at is null and not coalesce(p.is_synthetic_user,false)),
  'history',(select jsonb_agg(jsonb_build_object('version',version,'name',name,'statements',statements) order by version)
    from supabase_migrations.schema_migrations)
) as snapshot;

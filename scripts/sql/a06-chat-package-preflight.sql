with scoped_functions as (
  select p.oid, p.proname, p.oid::regprocedure::text as signature,
    pg_get_function_identity_arguments(p.oid) as identity_arguments,
    pg_get_function_result(p.oid) as result_type,
    pg_get_userbyid(p.proowner) as owner,
    p.prosecdef as security_definer, p.provolatile as volatility,
    p.proconfig as settings,
    has_function_privilege('anon', p.oid, 'EXECUTE') as anon_execute,
    has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_execute,
    pg_get_functiondef(p.oid) as definition,
    (select coalesce(jsonb_agg(jsonb_build_object(
      'grantee', case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end,
      'grantor', pg_get_userbyid(a.grantor), 'privilege', a.privilege_type,
      'grantable', a.is_grantable
    ) order by a.grantee, a.grantor, a.privilege_type), '[]'::jsonb)
      from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a) as grants
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname in (
    'send_beta_synthetic_profile_message', 'send_beta_synthetic_profile_message_v2',
    'beta_synthetic_profile_message_page', 'require_real_active_profile',
    'is_visible_beta_synthetic_profile', 'is_visible_beta_synthetic_activity'
  )
), scoped_tables as (
  select c.oid, n.nspname as schema, c.relname as name,
    c.relrowsecurity as rls_enabled, c.relforcerowsecurity as rls_forced,
    has_any_column_privilege('anon', c.oid, 'SELECT') as anon_select,
    has_any_column_privilege('anon', c.oid, 'INSERT') as anon_insert,
    has_any_column_privilege('authenticated', c.oid, 'SELECT') as authenticated_select,
    has_any_column_privilege('authenticated', c.oid, 'INSERT') as authenticated_insert,
    has_any_column_privilege('authenticated', c.oid, 'UPDATE') as authenticated_update,
    has_table_privilege('authenticated', c.oid, 'DELETE') as authenticated_delete
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relname in (
    'beta_synthetic_profile_messages', 'beta_synthetic_profile_interactions',
    'beta_synthetic_profiles', 'beta_synthetic_activities', 'media_assets'
  )
)
select jsonb_build_object(
  'identity', jsonb_build_object(
    'database', current_database(), 'role', current_user,
    'readOnly', current_setting('transaction_read_only'),
    'serverVersion', current_setting('server_version'),
    'projectRef', current_setting('app.settings.project_ref', true)
  ),
  'history', (select coalesce(jsonb_agg(jsonb_build_object(
    'version', version, 'name', name, 'statements', statements
  ) order by version), '[]'::jsonb) from supabase_migrations.schema_migrations),
  'functions', (select coalesce(jsonb_agg(to_jsonb(f) - 'oid' order by signature), '[]'::jsonb) from scoped_functions f),
  'tables', (select coalesce(jsonb_agg(to_jsonb(t) - 'oid' order by name), '[]'::jsonb) from scoped_tables t),
  'policies', (select coalesce(jsonb_agg(to_jsonb(p) order by tablename, policyname), '[]'::jsonb)
    from pg_policies p where schemaname = 'public'
      and tablename in (select name from scoped_tables)),
  'indexes', (select coalesce(jsonb_agg(jsonb_build_object(
    'table', c.relname, 'name', ic.relname, 'definition', pg_get_indexdef(i.indexrelid),
    'valid', i.indisvalid, 'ready', i.indisready, 'unique', i.indisunique,
    'predicate', pg_get_expr(i.indpred, i.indrelid),
    'keys', (select jsonb_agg(a.attname order by k.ordinality)
      from unnest(i.indkey) with ordinality k(attnum, ordinality)
      join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
      where k.ordinality <= i.indnkeyatts)
  ) order by ic.relname), '[]'::jsonb)
    from pg_index i join pg_class c on c.oid = i.indrelid
    join pg_class ic on ic.oid = i.indexrelid
    where c.oid = 'public.beta_synthetic_profile_messages'::regclass),
  'triggers', (select coalesce(jsonb_agg(jsonb_build_object(
    'name', t.tgname, 'enabled', t.tgenabled, 'definition', pg_get_triggerdef(t.oid),
    'function', t.tgfoid::regprocedure::text
  ) order by t.tgname), '[]'::jsonb) from pg_trigger t
    where t.tgrelid = 'public.beta_synthetic_profile_messages'::regclass and not t.tgisinternal),
  'messageCounts', (select jsonb_build_object(
    'total', count(*), 'notDeleted', count(*) filter (where deleted_at is null),
    'tableBytes', pg_total_relation_size('public.beta_synthetic_profile_messages'::regclass)
  ) from public.beta_synthetic_profile_messages),
  'clientRolesRestricted', not exists (
    select 1 from pg_roles where rolname in ('anon', 'authenticated') and (rolbypassrls or rolsuper)
  )
) as snapshot

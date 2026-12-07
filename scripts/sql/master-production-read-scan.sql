with public_tables as (
  select c.oid, n.nspname as schema_name, c.relname as table_name, c.relrowsecurity
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r'
),
public_functions as (
  select
    p.oid,
    p.proname,
    p.prosecdef,
    pg_get_function_identity_arguments(p.oid) as arguments,
    p.prosrc,
    has_function_privilege('anon', p.oid, 'execute') as anon_execute,
    has_function_privilege('authenticated', p.oid, 'execute') as authenticated_execute
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
),
table_sizes as (
  select
    c.relname as table_name,
    pg_total_relation_size(c.oid) as total_bytes
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'auth', 'storage') and c.relkind = 'r'
  order by pg_total_relation_size(c.oid) desc
  limit 20
),
provider_counts as (
  select provider, count(*)::integer as count_value
  from auth.identities
  group by provider
  order by provider
),
publication_tables as (
  select pubname, schemaname, tablename
  from pg_publication_tables
  order by pubname, schemaname, tablename
)
select jsonb_build_object(
  'database_bytes', pg_database_size(current_database()),
  'server_version', current_setting('server_version'),
  'extensions', (
    select coalesce(jsonb_agg(extname order by extname), '[]'::jsonb)
    from pg_extension
  ),
  'public_table_count', (select count(*) from public_tables),
  'public_tables_without_rls', (
    select coalesce(jsonb_agg(table_name order by table_name), '[]'::jsonb)
    from public_tables
    where not relrowsecurity
  ),
  'policy_count', (
    select count(*) from pg_policies where schemaname = 'public'
  ),
  'security_definer_count', (
    select count(*) from public_functions where prosecdef
  ),
  'anon_executable_security_definers', (
    select coalesce(jsonb_agg(jsonb_build_object('name', proname, 'arguments', arguments) order by proname, arguments), '[]'::jsonb)
    from public_functions
    where prosecdef and anon_execute
  ),
  'anon_executable_writer_security_definers', (
    select coalesce(jsonb_agg(jsonb_build_object('name', proname, 'arguments', arguments) order by proname, arguments), '[]'::jsonb)
    from public_functions
    where prosecdef
      and anon_execute
      and prosrc ~* '\m(insert|update|delete|truncate)\M'
  ),
  'authenticated_executable_security_definers', (
    select count(*) from public_functions where prosecdef and authenticated_execute
  ),
  'storage_bucket_count', (select count(*) from storage.buckets),
  'storage_object_count', (select count(*) from storage.objects),
  'storage_object_metadata_bytes', (
    select coalesce(sum((metadata ->> 'size')::bigint), 0)
    from storage.objects
    where metadata ? 'size' and (metadata ->> 'size') ~ '^[0-9]+$'
  ),
  'auth_user_count', (select count(*) from auth.users),
  'auth_confirmed_user_count', (select count(*) from auth.users where email_confirmed_at is not null or phone_confirmed_at is not null),
  'auth_banned_user_count', (select count(*) from auth.users where banned_until is not null and banned_until > now()),
  'auth_provider_counts', (
    select coalesce(jsonb_agg(jsonb_build_object('provider', provider, 'count', count_value)), '[]'::jsonb)
    from provider_counts
  ),
  'realtime_publication_tables', (
    select coalesce(jsonb_agg(jsonb_build_object('publication', pubname, 'schema', schemaname, 'table', tablename)), '[]'::jsonb)
    from publication_tables
    where pubname = 'supabase_realtime'
  ),
  'top_table_sizes', (
    select coalesce(jsonb_agg(jsonb_build_object('table', table_name, 'bytes', total_bytes)), '[]'::jsonb)
    from table_sizes
  ),
  'profile_counts', (
    select jsonb_build_object(
      'total', count(*),
      'real', count(*) filter (where not coalesce(is_synthetic_user, false)),
      'synthetic', count(*) filter (where coalesce(is_synthetic_user, false)),
      'active_launch_ready_real', count(*) filter (
        where not coalesce(is_synthetic_user, false)
          and status = 'active'
          and deleted_at is null
          and profile_completed_at is not null
          and coalesce(completion_score, 0) >= 70
      )
    )
    from public.profiles
  )
) as master_scan;

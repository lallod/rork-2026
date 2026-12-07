select jsonb_build_object(
  'functions', (
    select jsonb_agg(
      jsonb_build_object(
        'name', p.oid::regprocedure::text,
        'result', pg_get_function_result(p.oid)
      )
      order by p.proname
    )
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('synthetic_user_readiness_report', 'synthetic_user_readiness_search')
  ),
  'profile_columns', (
    select jsonb_agg(
      jsonb_build_object(
        'name', c.column_name,
        'data_type', c.data_type,
        'udt_schema', c.udt_schema,
        'udt_name', c.udt_name
      )
      order by c.ordinal_position
    )
    from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name = 'profiles'
      and c.column_name in (
        'user_id',
        'email',
        'display_name',
        'role',
        'status',
        'verification_status',
        'completion_score',
        'is_synthetic_user',
        'synthetic_source',
        'synthetic_batch_id',
        'created_at'
      )
  )
) as contract;

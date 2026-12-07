with foreign_keys as (
  select
    con.conrelid,
    con.conname,
    con.conkey,
    ns.nspname as schema_name,
    cls.relname as table_name
  from pg_constraint con
  join pg_class cls on cls.oid = con.conrelid
  join pg_namespace ns on ns.oid = cls.relnamespace
  where con.contype = 'f'
    and ns.nspname = 'public'
),
missing_fk_indexes as (
  select fk.schema_name, fk.table_name, fk.conname, fk.conkey
  from foreign_keys fk
  where not exists (
    select 1
    from pg_index idx
    where idx.indrelid = fk.conrelid
      and idx.indisvalid
      and idx.indisready
      and (idx.indkey::smallint[])[0:cardinality(fk.conkey) - 1] = fk.conkey
  )
),
table_stats as (
  select
    relname as table_name,
    n_live_tup,
    n_dead_tup,
    seq_scan,
    idx_scan,
    last_analyze,
    last_autoanalyze,
    last_vacuum,
    last_autovacuum
  from pg_stat_user_tables
  where schemaname = 'public'
),
index_stats as (
  select
    relname as table_name,
    indexrelname as index_name,
    idx_scan,
    pg_relation_size(indexrelid) as bytes
  from pg_stat_user_indexes
  where schemaname = 'public'
),
connections as (
  select state, count(*)::integer as count
  from pg_stat_activity
  where datname = current_database()
  group by state
),
statement_stats as (
  select
    calls,
    round(total_exec_time::numeric, 2) as total_exec_ms,
    round(mean_exec_time::numeric, 2) as mean_exec_ms,
    rows,
    left(regexp_replace(query, '\s+', ' ', 'g'), 180) as query_preview
  from pg_stat_statements
  where dbid = (select oid from pg_database where datname = current_database())
    and query not ilike '%pg_stat_statements%'
  order by total_exec_time desc
  limit 20
)
select jsonb_build_object(
  'missing_foreign_key_index_count', (select count(*) from missing_fk_indexes),
  'missing_foreign_key_indexes', coalesce((select jsonb_agg(to_jsonb(row_value) order by table_name, conname) from missing_fk_indexes row_value), '[]'::jsonb),
  'highest_dead_tuple_tables', coalesce((select jsonb_agg(to_jsonb(row_value) order by n_dead_tup desc) from (select * from table_stats order by n_dead_tup desc limit 20) row_value), '[]'::jsonb),
  'highest_sequential_scan_tables', coalesce((select jsonb_agg(to_jsonb(row_value) order by seq_scan desc) from (select * from table_stats order by seq_scan desc limit 20) row_value), '[]'::jsonb),
  'unused_index_count', (select count(*) from index_stats where idx_scan = 0 and bytes > 0),
  'largest_unused_indexes', coalesce((select jsonb_agg(to_jsonb(row_value) order by bytes desc) from (select * from index_stats where idx_scan = 0 order by bytes desc limit 30) row_value), '[]'::jsonb),
  'connections', coalesce((select jsonb_agg(to_jsonb(row_value)) from connections row_value), '[]'::jsonb),
  'top_statements', coalesce((select jsonb_agg(to_jsonb(row_value) order by total_exec_ms desc) from statement_stats row_value), '[]'::jsonb)
) as performance_scan;

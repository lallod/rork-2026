with foreign_keys as (
  select
    con.conrelid,
    con.conname,
    con.conkey,
    ns.nspname as schema_name,
    cls.relname as table_name,
    array_agg(att.attname order by key_column.ordinality) as column_names
  from pg_constraint con
  join pg_class cls on cls.oid = con.conrelid
  join pg_namespace ns on ns.oid = cls.relnamespace
  cross join lateral unnest(con.conkey) with ordinality as key_column(attnum, ordinality)
  join pg_attribute att on att.attrelid = con.conrelid and att.attnum = key_column.attnum
  where con.contype = 'f'
    and ns.nspname = 'public'
  group by con.conrelid, con.conname, con.conkey, ns.nspname, cls.relname
),
missing as (
  select *
  from foreign_keys fk
  where not exists (
    select 1
    from pg_index idx
    where idx.indrelid = fk.conrelid
      and idx.indisvalid
      and idx.indisready
      and (idx.indkey::smallint[])[0:cardinality(fk.conkey) - 1] = fk.conkey
  )
)
select
  schema_name,
  table_name,
  conname,
  column_names,
  format(
    'create index if not exists %I on %I.%I (%s);',
    left(table_name || '_' || array_to_string(column_names, '_') || '_fk_idx', 63),
    schema_name,
    table_name,
    (select string_agg(format('%I', column_name), ', ') from unnest(column_names) column_name)
  ) as suggested_sql
from missing
order by schema_name, table_name, conname;

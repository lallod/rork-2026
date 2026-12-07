-- C04: one named table, columns and constraints only.
-- SELECT from PostgreSQL catalogs; no receipt/member rows or app functions.
with target as (
  select c.oid from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid=c.relnamespace
      where n.nspname='c03_data_edits' and c.relname='receipts' and c.relkind='r'
      )
      select 'column'::text as kind, a.attname::text as name,
        jsonb_build_object(
            'position',a.attnum,'type',pg_catalog.format_type(a.atttypid,a.atttypmod),
                'not_null',a.attnotnull,
                    'default',pg_catalog.pg_get_expr(d.adbin,d.adrelid),
                        'identity',a.attidentity::text,'generated',a.attgenerated::text
                          ) as metadata
                          from target t join pg_catalog.pg_attribute a on a.attrelid=t.oid
                          left join pg_catalog.pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
                          where a.attnum>0 and not a.attisdropped
                          union all
                          select 'constraint'::text, c.conname::text,
                            jsonb_build_object(
                                'type',c.contype::text,
                                    'columns',coalesce((select jsonb_agg(a.attname order by k.ordinality)
                                          from unnest(c.conkey) with ordinality k(attnum,ordinality)
                                                join pg_catalog.pg_attribute a on a.attrelid=c.conrelid and a.attnum=k.attnum),'[]'::jsonb),
                                                    'definition',pg_catalog.pg_get_constraintdef(c.oid),
                                                        'validated',c.convalidated,'deferrable',c.condeferrable,'initially_deferred',c.condeferred
                                                          )
                                                          from target t join pg_catalog.pg_constraint c on c.conrelid=t.oid
                                                          order by kind,name;
                                                          
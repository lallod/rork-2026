with storage_inventory as (
  select
    object_row.bucket_id,
    count(*)::bigint as object_count,
    coalesce(sum(
      case
        when coalesce(object_row.metadata->>'size', '') ~ '^[0-9]+$'
          then (object_row.metadata->>'size')::bigint
        else 0
      end
    ), 0)::bigint as byte_size
  from storage.objects object_row
  group by object_row.bucket_id
), path_columns as (
  select table_name, column_name, data_type
  from information_schema.columns
  where table_schema = 'public'
    and (
      column_name like '%storage_path%'
      or column_name in ('media_uri', 'media_url', 'external_url')
    )
)
select
  coalesce((select jsonb_agg(to_jsonb(storage_inventory) order by byte_size desc) from storage_inventory), '[]'::jsonb) as storage,
  coalesce((select jsonb_agg(to_jsonb(path_columns) order by table_name, column_name) from path_columns), '[]'::jsonb) as possible_reference_columns;

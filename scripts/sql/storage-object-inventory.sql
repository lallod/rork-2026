with bucket_inventory as (
  select
    bucket_id,
    count(*)::integer as object_count,
    count(distinct owner_id)::integer as owner_count,
    coalesce(sum(case when metadata ? 'size' then (metadata->>'size')::bigint else 0 end), 0)::bigint as total_bytes,
    min(created_at) as first_created_at,
    max(created_at) as last_created_at
  from storage.objects
  group by bucket_id
), orphan_inventory as (
  select
    count(*)::integer as objects_without_auth_owner,
    count(*) filter (where name ~ '^[0-9a-f-]{36}/[0-9]{14}-[0-9a-f]{8}/')::integer as lifecycle_path_objects,
    count(*) filter (where created_at >= timestamptz '2026-07-30 18:00:00+00' and created_at < timestamptz '2026-07-30 20:00:00+00')::integer as lifecycle_window_objects
  from storage.objects o
  where not exists (select 1 from auth.users u where u.id::text = o.owner_id)
)
select
  coalesce((select jsonb_agg(to_jsonb(bucket_inventory) order by object_count desc, bucket_id) from bucket_inventory), '[]'::jsonb) as buckets,
  orphan_inventory.*
from orphan_inventory;

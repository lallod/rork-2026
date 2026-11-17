-- Queue abandoned report evidence metadata after the owning client has removed
-- the corresponding private storage objects.

create or replace function public.queue_unlinked_report_media_for_deletion(target_media_asset_ids uuid[])
returns setof uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'Authentication required.';
  end if;

  return query
  with candidates as (
    select asset.id
    from public.media_assets asset
    where asset.id = any(coalesce(target_media_asset_ids, '{}'::uuid[]))
      and asset.owner_id = current_user_id
      and asset.bucket = 'reports-media'
      and asset.deleted_at is null
      and public.media_asset_reference_count(asset.id) = 0
      and not exists (
        select 1
        from public.media_deletion_queue queue_row
        where queue_row.media_asset_id = asset.id
          and queue_row.status in ('pending', 'processing', 'failed')
      )
  ), queued as (
    insert into public.media_deletion_queue (
      media_asset_id,
      requested_by,
      reason,
      status,
      not_before
    )
    select
      candidate.id,
      current_user_id,
      'abandoned_report_upload',
      'pending',
      now()
    from candidates candidate
    on conflict do nothing
    returning media_asset_id
  )
  select queued.media_asset_id from queued;
end;
$$;

revoke all on function public.queue_unlinked_report_media_for_deletion(uuid[]) from public, anon;
grant execute on function public.queue_unlinked_report_media_for_deletion(uuid[]) to authenticated;

notify pgrst, 'reload schema';

-- C05 candidate only. No schedule, feature flag, existing function or grant changes.
create or replace function public.service_claim_account_deletion_scoped(target_request_id uuid)
returns table(request_id uuid, target_user_id uuid, subject_hash text, failure_count integer)
language plpgsql
security definer
set search_path = public
as $$
begin
  if target_request_id is null then raise exception 'A target request is required.'; end if;
  return query
  with due as (
    select request.id
    from public.account_deletion_requests request
    where request.id = target_request_id
      and request.user_id is not null
      and request.legal_hold_reason is null
      and request.failure_count < 5
      and (
        (request.status in ('requested', 'failed') and request.scheduled_for <= now())
        or (request.status = 'processing' and request.updated_at <= now() - interval '15 minutes')
      )
    for update skip locked
  )
  update public.account_deletion_requests request
  set status = 'processing', last_error = null, updated_at = now(),
      metadata = request.metadata || jsonb_build_object('processing_started_at', now())
  from due
  where request.id = due.id
  returning request.id, request.user_id, request.subject_hash, request.failure_count;
end;
$$;

create or replace function public.service_claim_media_deletion_scoped(target_queue_id uuid)
returns table(queue_id uuid, media_asset_id uuid, bucket text, storage_path text, attempt_count integer)
language plpgsql
security definer
set search_path = public
as $$
begin
  if target_queue_id is null then raise exception 'A target queue item is required.'; end if;
  if not exists (
    select 1 from public.feature_flags flag
    where flag.key = 'media_cleanup_enabled' and flag.enabled = true
      and flag.metadata->>'production_ready' = 'true'
  ) then raise exception 'Media cleanup is not enabled for production.'; end if;

  update public.media_deletion_queue queue_row
  set status = 'cancelled', completed_at = now(), locked_at = null,
      last_error = 'Deletion cancelled because the media asset is referenced', updated_at = now()
  where queue_row.id = target_queue_id
    and queue_row.status in ('pending', 'failed') and queue_row.not_before <= now()
    and public.media_asset_reference_count(queue_row.media_asset_id) > 0;

  return query
  with candidates as materialized (
    select queue_row.id
    from public.media_deletion_queue queue_row
    join public.media_assets asset on asset.id = queue_row.media_asset_id
    where queue_row.id = target_queue_id
      and queue_row.status in ('pending', 'failed') and queue_row.not_before <= now()
      and asset.deleted_at is null
      and public.media_asset_reference_count(queue_row.media_asset_id) = 0
    for update of queue_row skip locked
  ), claimed as (
    update public.media_deletion_queue queue_row
    set status = 'processing', attempt_count = queue_row.attempt_count + 1,
        locked_at = now(), last_error = null, updated_at = now()
    from candidates where queue_row.id = candidates.id
    returning queue_row.id, queue_row.media_asset_id, queue_row.attempt_count
  ), marked as (
    update public.media_assets asset set processing_status = 'deleting', processing_error = null
    where asset.id in (select claimed.media_asset_id from claimed)
    returning asset.id, asset.bucket::text, asset.storage_path
  )
  select claimed.id, claimed.media_asset_id, marked.bucket, marked.storage_path, claimed.attempt_count
  from claimed join marked on marked.id = claimed.media_asset_id;
end;
$$;

revoke all on function public.service_claim_account_deletion_scoped(uuid) from public, anon, authenticated;
revoke all on function public.service_claim_media_deletion_scoped(uuid) from public, anon, authenticated;
grant execute on function public.service_claim_account_deletion_scoped(uuid) to service_role;
grant execute on function public.service_claim_media_deletion_scoped(uuid) to service_role;

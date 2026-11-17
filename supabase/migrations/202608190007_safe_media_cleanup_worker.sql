-- Reference-aware delayed media cleanup. No job can be claimed unless the
-- cleanup flag is both enabled and marked production-ready.

alter table public.media_assets
  drop constraint if exists media_assets_processing_status_allowed;

alter table public.media_assets
  add constraint media_assets_processing_status_allowed
  check (processing_status in ('legacy', 'pending', 'processing', 'ready', 'failed', 'deleting'));

create or replace function public.media_asset_reference_count(target_media_asset_id uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select (
    (select count(*) from public.profile_photos row_value where row_value.media_asset_id = target_media_asset_id and row_value.deleted_at is null)
    + (select count(*) from public.profile_verifications row_value where row_value.selfie_media_asset_id = target_media_asset_id and row_value.deleted_at is null)
    + (select count(*) from public.post_media row_value where row_value.media_asset_id = target_media_asset_id and row_value.deleted_at is null)
    + (select count(*) from public.stories row_value where row_value.media_asset_id = target_media_asset_id and row_value.deleted_at is null)
    + (select count(*) from public.messages row_value where row_value.media_asset_id = target_media_asset_id and row_value.deleted_at is null)
    + (select count(*) from public.message_attachments row_value where row_value.media_asset_id = target_media_asset_id and row_value.deleted_at is null)
    + (select count(*) from public.service_providers row_value where target_media_asset_id in (row_value.profile_media_asset_id, row_value.cover_media_asset_id) and row_value.deleted_at is null)
    + (
      select count(*)
      from public.service_gallery row_value
      join public.services service on service.id = row_value.service_id
      where row_value.media_asset_id = target_media_asset_id and service.deleted_at is null
    )
    + (select count(*) from public.events row_value where row_value.cover_media_asset_id = target_media_asset_id and row_value.deleted_at is null)
    + (select count(*) from public.reports row_value where target_media_asset_id = any(coalesce(row_value.evidence_media_asset_ids, '{}'::uuid[])))
    + (select count(*) from public.synthetic_photo_pool row_value where row_value.media_asset_id = target_media_asset_id and row_value.deleted_at is null)
  )::integer;
$$;

create or replace function public.guard_media_asset_not_deleting()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  argument_index integer;
  media_id_value uuid;
  raw_value text;
begin
  for argument_index in 0..(tg_nargs - 1)
  loop
    raw_value := nullif(to_jsonb(new)->>tg_argv[argument_index], '');
    if raw_value is null then
      continue;
    end if;
    begin
      media_id_value := raw_value::uuid;
    exception when others then
      continue;
    end;

    if exists (
      select 1
      from public.media_deletion_queue queue_row
      where queue_row.media_asset_id = media_id_value
        and queue_row.status = 'processing'
    ) then
      raise exception 'Media asset is being deleted and cannot receive new references.';
    end if;
  end loop;
  return new;
end;
$$;

create or replace function public.guard_report_media_not_deleting()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (
    select 1
    from public.media_deletion_queue queue_row
    where queue_row.status = 'processing'
      and queue_row.media_asset_id = any(coalesce(new.evidence_media_asset_ids, '{}'::uuid[]))
  ) then
    raise exception 'Report evidence contains media that is being deleted.';
  end if;
  return new;
end;
$$;

drop trigger if exists profile_photos_media_not_deleting on public.profile_photos;
create trigger profile_photos_media_not_deleting before insert or update of media_asset_id on public.profile_photos
for each row execute function public.guard_media_asset_not_deleting('media_asset_id');

drop trigger if exists profile_verifications_media_not_deleting on public.profile_verifications;
create trigger profile_verifications_media_not_deleting before insert or update of selfie_media_asset_id on public.profile_verifications
for each row execute function public.guard_media_asset_not_deleting('selfie_media_asset_id');

drop trigger if exists post_media_media_not_deleting on public.post_media;
create trigger post_media_media_not_deleting before insert or update of media_asset_id on public.post_media
for each row execute function public.guard_media_asset_not_deleting('media_asset_id');

drop trigger if exists stories_media_not_deleting on public.stories;
create trigger stories_media_not_deleting before insert or update of media_asset_id on public.stories
for each row execute function public.guard_media_asset_not_deleting('media_asset_id');

drop trigger if exists messages_media_not_deleting on public.messages;
create trigger messages_media_not_deleting before insert or update of media_asset_id on public.messages
for each row execute function public.guard_media_asset_not_deleting('media_asset_id');

drop trigger if exists message_attachments_media_not_deleting on public.message_attachments;
create trigger message_attachments_media_not_deleting before insert or update of media_asset_id on public.message_attachments
for each row execute function public.guard_media_asset_not_deleting('media_asset_id');

drop trigger if exists service_providers_media_not_deleting on public.service_providers;
create trigger service_providers_media_not_deleting before insert or update of profile_media_asset_id, cover_media_asset_id on public.service_providers
for each row execute function public.guard_media_asset_not_deleting('profile_media_asset_id', 'cover_media_asset_id');

drop trigger if exists service_gallery_media_not_deleting on public.service_gallery;
create trigger service_gallery_media_not_deleting before insert or update of media_asset_id on public.service_gallery
for each row execute function public.guard_media_asset_not_deleting('media_asset_id');

drop trigger if exists events_media_not_deleting on public.events;
create trigger events_media_not_deleting before insert or update of cover_media_asset_id on public.events
for each row execute function public.guard_media_asset_not_deleting('cover_media_asset_id');

drop trigger if exists synthetic_photo_pool_media_not_deleting on public.synthetic_photo_pool;
create trigger synthetic_photo_pool_media_not_deleting before insert or update of media_asset_id on public.synthetic_photo_pool
for each row execute function public.guard_media_asset_not_deleting('media_asset_id');

drop trigger if exists reports_media_not_deleting on public.reports;
create trigger reports_media_not_deleting before insert or update of evidence_media_asset_ids on public.reports
for each row execute function public.guard_report_media_not_deleting();

create or replace function public.service_claim_media_deletions(requested_limit integer default 20)
returns table(
  queue_id uuid,
  media_asset_id uuid,
  bucket text,
  storage_path text,
  attempt_count integer
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1
    from public.feature_flags flag
    where flag.key = 'media_cleanup_enabled'
      and flag.enabled = true
      and flag.metadata->>'production_ready' = 'true'
  ) then
    raise exception 'Media cleanup is not enabled for production.';
  end if;

  update public.media_deletion_queue queue_row
  set
    status = 'cancelled',
    completed_at = now(),
    locked_at = null,
    last_error = 'Deletion cancelled because the media asset is referenced',
    updated_at = now()
  where queue_row.status in ('pending', 'failed')
    and queue_row.not_before <= now()
    and public.media_asset_reference_count(queue_row.media_asset_id) > 0;

  return query
  with candidates as materialized (
    select queue_row.id
    from public.media_deletion_queue queue_row
    join public.media_assets asset on asset.id = queue_row.media_asset_id
    where queue_row.status in ('pending', 'failed')
      and queue_row.not_before <= now()
      and asset.deleted_at is null
      and public.media_asset_reference_count(queue_row.media_asset_id) = 0
    order by queue_row.not_before, queue_row.created_at
    for update of queue_row skip locked
    limit least(greatest(coalesce(requested_limit, 20), 1), 50)
  ), claimed as (
    update public.media_deletion_queue queue_row
    set
      status = 'processing',
      attempt_count = queue_row.attempt_count + 1,
      locked_at = now(),
      last_error = null,
      updated_at = now()
    from candidates
    where queue_row.id = candidates.id
    returning queue_row.id, queue_row.media_asset_id, queue_row.attempt_count
  ), marked as (
    update public.media_assets asset
    set processing_status = 'deleting', processing_error = null
    where asset.id in (select claimed.media_asset_id from claimed)
    returning asset.id, asset.bucket::text, asset.storage_path
  )
  select claimed.id, claimed.media_asset_id, marked.bucket, marked.storage_path, claimed.attempt_count
  from claimed
  join marked on marked.id = claimed.media_asset_id;
end;
$$;

create or replace function public.service_complete_media_deletion(target_queue_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  asset_id_value uuid;
begin
  select queue_row.media_asset_id
  into asset_id_value
  from public.media_deletion_queue queue_row
  where queue_row.id = target_queue_id and queue_row.status = 'processing'
  for update;

  if asset_id_value is null then
    raise exception 'Processing media deletion job not found.';
  end if;
  if public.media_asset_reference_count(asset_id_value) > 0 then
    raise exception 'Media asset gained a reference during deletion.';
  end if;

  update public.media_variants
  set deleted_at = coalesce(deleted_at, now())
  where media_asset_id = asset_id_value;

  update public.media_assets
  set deleted_at = coalesce(deleted_at, now()), processing_error = null
  where id = asset_id_value;

  update public.media_deletion_queue
  set status = 'completed', completed_at = now(), locked_at = null, last_error = null, updated_at = now()
  where id = target_queue_id;
  return true;
end;
$$;

create or replace function public.service_fail_media_deletion(
  target_queue_id uuid,
  failure_message text,
  retry_at timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  asset_id_value uuid;
begin
  update public.media_deletion_queue
  set
    status = 'failed',
    not_before = greatest(coalesce(retry_at, now() + interval '15 minutes'), now() + interval '1 minute'),
    locked_at = null,
    last_error = left(coalesce(failure_message, 'Media deletion failed'), 1000),
    updated_at = now()
  where id = target_queue_id and status = 'processing'
  returning media_asset_id into asset_id_value;

  if asset_id_value is not null then
    update public.media_assets
    set
      processing_status = 'failed',
      processing_error = left(coalesce(failure_message, 'Media deletion failed'), 1000)
    where id = asset_id_value and deleted_at is null;
  end if;
  return asset_id_value is not null;
end;
$$;

create or replace function public.admin_media_cleanup_dry_run(requested_limit integer default 50)
returns table(
  queue_id uuid,
  media_asset_id uuid,
  bucket text,
  storage_path text,
  status text,
  not_before timestamptz,
  reference_count integer,
  variant_count bigint,
  total_tracked_bytes bigint,
  eligible boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Admin access required.';
  end if;

  return query
  select
    queue_row.id,
    queue_row.media_asset_id,
    asset.bucket::text,
    asset.storage_path,
    queue_row.status,
    queue_row.not_before,
    public.media_asset_reference_count(asset.id),
    (select count(*) from public.media_variants variant where variant.media_asset_id = asset.id and variant.deleted_at is null),
    coalesce(asset.byte_size, 0) + coalesce((
      select sum(variant.byte_size) from public.media_variants variant
      where variant.media_asset_id = asset.id and variant.deleted_at is null
    ), 0),
    queue_row.status in ('pending', 'failed')
      and queue_row.not_before <= now()
      and public.media_asset_reference_count(asset.id) = 0
      and asset.deleted_at is null
  from public.media_deletion_queue queue_row
  join public.media_assets asset on asset.id = queue_row.media_asset_id
  where queue_row.status in ('pending', 'failed', 'processing')
  order by queue_row.not_before, queue_row.created_at
  limit least(greatest(coalesce(requested_limit, 50), 1), 200);
end;
$$;

revoke all on function public.media_asset_reference_count(uuid) from public, anon, authenticated;
revoke all on function public.guard_media_asset_not_deleting() from public;
revoke all on function public.guard_report_media_not_deleting() from public;
revoke all on function public.service_claim_media_deletions(integer) from public, anon, authenticated;
revoke all on function public.service_complete_media_deletion(uuid) from public, anon, authenticated;
revoke all on function public.service_fail_media_deletion(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.service_claim_media_deletions(integer) to service_role;
grant execute on function public.service_complete_media_deletion(uuid) to service_role;
grant execute on function public.service_fail_media_deletion(uuid, text, timestamptz) to service_role;
revoke all on function public.admin_media_cleanup_dry_run(integer) from public, anon;
grant execute on function public.admin_media_cleanup_dry_run(integer) to authenticated;

notify pgrst, 'reload schema';

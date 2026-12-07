-- Publish a complete profile photo selection in one database transaction.
-- Storage uploads happen first; existing photos remain active until every
-- requested path has a valid profile_photos row owned by the caller.

create or replace function public.commit_profile_photo_replacement(storage_paths_value text[])
returns table(
  profile_photo_id uuid,
  storage_path text,
  sort_order integer,
  is_primary boolean,
  moderation_status public.moderation_status
)
language plpgsql
security definer
set search_path = public
as $$
declare
  owner_user_id uuid := auth.uid();
  requested_count integer;
  matched_count integer;
begin
  if owner_user_id is null then
    raise exception 'Authentication required.';
  end if;

  requested_count := coalesce(array_length(storage_paths_value, 1), 0);
  if requested_count < 1 or requested_count > 6 then
    raise exception 'Choose between one and six profile photos.';
  end if;
  if exists (
    select 1
    from unnest(storage_paths_value) requested(path)
    where trim(coalesce(requested.path, '')) = ''
  ) then
    raise exception 'Profile photo paths cannot be empty.';
  end if;
  if (select count(distinct requested.path) from unnest(storage_paths_value) requested(path)) <> requested_count then
    raise exception 'Profile photos cannot contain duplicate paths.';
  end if;

  select count(*)
  into matched_count
  from public.profile_photos photo
  join public.media_assets asset on asset.id = photo.media_asset_id
  where photo.user_id = owner_user_id
    and photo.storage_path = any(storage_paths_value)
    and photo.deleted_at is null
    and asset.owner_id = owner_user_id
    and asset.bucket = 'profile-photos'::public.media_bucket
    and asset.deleted_at is null;

  if matched_count <> requested_count then
    raise exception 'Every selected profile photo must be uploaded and owned by the current account.';
  end if;

  -- Clear the partial unique primary index before assigning the new primary.
  update public.profile_photos
  set is_primary = false
  where user_id = owner_user_id
    and deleted_at is null
    and is_primary = true;

  update public.profile_photos photo
  set
    sort_order = requested.ordinality::integer - 1,
    is_primary = requested.ordinality = 1
  from unnest(storage_paths_value) with ordinality requested(path, ordinality)
  where photo.user_id = owner_user_id
    and photo.storage_path = requested.path
    and photo.deleted_at is null;

  -- The deletion trigger queues only photos no longer present in the final set.
  update public.profile_photos
  set
    deleted_at = now(),
    is_primary = false
  where user_id = owner_user_id
    and deleted_at is null
    and not (storage_path = any(storage_paths_value));

  update public.media_deletion_queue queue_row
  set
    status = 'cancelled',
    completed_at = now(),
    last_error = 'Retained by a later profile photo replacement',
    updated_at = now()
  where queue_row.status in ('pending', 'failed')
    and exists (
      select 1
      from public.profile_photos photo
      where photo.media_asset_id = queue_row.media_asset_id
        and photo.user_id = owner_user_id
        and photo.storage_path = any(storage_paths_value)
        and photo.deleted_at is null
    );

  return query
  select
    photo.id,
    photo.storage_path,
    photo.sort_order,
    photo.is_primary,
    photo.status
  from public.profile_photos photo
  where photo.user_id = owner_user_id
    and photo.storage_path = any(storage_paths_value)
    and photo.deleted_at is null
  order by photo.sort_order, photo.created_at;
end;
$$;

revoke all on function public.commit_profile_photo_replacement(text[]) from public;
grant execute on function public.commit_profile_photo_replacement(text[]) to authenticated;

notify pgrst, 'reload schema';

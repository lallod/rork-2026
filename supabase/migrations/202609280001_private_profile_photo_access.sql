-- Apply the same privacy decision to legacy Storage reads as to the resolver.
-- V2 variants remain resolver-only for other users. Existing bucket policies
-- still apply; this restrictive policy never opens access to another bucket.
create or replace function public.can_read_profile_storage_object(object_path text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  viewer_id uuid := auth.uid();
begin
  if viewer_id is null then
    return false;
  end if;
  if public.is_admin() or (storage.foldername(object_path))[1] = viewer_id::text then
    return true;
  end if;
  if (storage.foldername(object_path))[2] = 'v2' then
    return false;
  end if;

  return exists (
    select 1
    from public.media_assets asset
    join public.profile_photos photo on photo.media_asset_id = asset.id
      and photo.user_id = asset.owner_id
    where asset.bucket = 'profile-photos'
      and asset.storage_path = object_path
      and asset.status = 'approved'
      and asset.deleted_at is null
      and photo.status = 'approved'
      and photo.deleted_at is null
      and public.profile_photo_access_level(photo.user_id, viewer_id) = 'full'
  );
end;
$$;

revoke all on function public.can_read_profile_storage_object(text)
  from public, anon, authenticated, service_role;
grant execute on function public.can_read_profile_storage_object(text)
  to anon, authenticated, service_role;

drop policy if exists "storage_profile_photo_privacy_guard" on storage.objects;
create policy "storage_profile_photo_privacy_guard" on storage.objects
as restrictive for select to anon, authenticated
using (
  bucket_id <> 'profile-photos'
  or public.can_read_profile_storage_object(name)
);

-- CASE resolves string literals to text; explicitly preserve the enum type.
create or replace function public.respond_profile_photo_access(
  request_id_value uuid,
  approve boolean
)
returns public.photo_access_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  owner_user_id uuid := auth.uid();
  request_row public.photo_access_requests;
begin
  if owner_user_id is null then
    raise exception 'Authentication required.';
  end if;

  select *
  into request_row
  from public.photo_access_requests request_value
  where request_value.id = request_id_value
    and request_value.owner_id = owner_user_id
  for update;

  if request_row.id is null then
    raise exception 'Photo access request was not found.';
  end if;
  if request_row.status <> 'pending' then
    raise exception 'Photo access request has already been handled.';
  end if;
  if public.has_block_between(request_row.owner_id, request_row.requester_id) then
    raise exception 'Photo access cannot be granted between blocked profiles.';
  end if;

  update public.photo_access_requests
  set
    status = (case when approve then 'approved' else 'rejected' end)::public.photo_access_request_status,
    responded_at = now(),
    updated_at = now()
  where id = request_row.id
  returning * into request_row;

  if approve then
    update public.photo_access_grants
    set revoked_at = now(), revoke_reason = 'replaced'
    where owner_id = request_row.owner_id
      and viewer_id = request_row.requester_id
      and revoked_at is null;

    insert into public.photo_access_grants (
      request_id,
      owner_id,
      viewer_id,
      granted_by
    ) values (
      request_row.id,
      request_row.owner_id,
      request_row.requester_id,
      owner_user_id
    );
  end if;

  return request_row;
end;
$$;

notify pgrst, 'reload schema';

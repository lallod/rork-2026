-- Reference only; compare applied state and obtain rollback approval first.
begin;
drop policy if exists "storage_profile_photo_privacy_guard" on storage.objects;
drop function if exists public.can_read_profile_storage_object(text);
CREATE OR REPLACE FUNCTION public.respond_profile_photo_access(request_id_value uuid, approve boolean)
 RETURNS photo_access_requests
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    status = case when approve then 'approved' else 'rejected' end,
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
$function$

notify pgrst, 'reload schema';
commit;

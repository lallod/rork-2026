-- Profile media is account-setup data. Real incomplete profiles must be able to
-- upload it before the stricter launch-ready activity gate can become true.

create or replace function public.guard_media_asset_visible_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null or new.status in ('hidden', 'deleted', 'rejected') then
    return new;
  end if;

  if not public.is_real_available_profile(new.owner_id) then
    raise exception 'Media asset owner requires an available real profile.';
  end if;

  return new;
end;
$$;

create or replace function public.guard_profile_photo_visible_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null or new.status in ('hidden', 'deleted', 'rejected') then
    return new;
  end if;

  if not public.is_real_available_profile(new.user_id) then
    raise exception 'Profile photo owner requires an available real profile.';
  end if;

  if new.media_asset_id is not null and not exists (
    select 1
    from public.media_assets ma
    where ma.id = new.media_asset_id
      and ma.deleted_at is null
      and ma.owner_id = new.user_id
  ) then
    raise exception 'Profile photo media asset must belong to the same available profile.';
  end if;

  return new;
end;
$$;

create or replace function public.guard_profile_verification_visible_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null or new.status in ('hidden', 'deleted', 'rejected') then
    return new;
  end if;

  if not public.is_real_available_profile(new.user_id) then
    raise exception 'Profile verification owner requires an available real profile.';
  end if;

  if new.selfie_media_asset_id is not null and not exists (
    select 1
    from public.media_assets ma
    where ma.id = new.selfie_media_asset_id
      and ma.deleted_at is null
      and ma.owner_id = new.user_id
  ) then
    raise exception 'Profile verification media asset must belong to the same available profile.';
  end if;

  return new;
end;
$$;

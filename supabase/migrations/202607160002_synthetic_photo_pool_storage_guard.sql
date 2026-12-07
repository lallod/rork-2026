-- Prevent the old per-profile synthetic photo pattern from growing again.
-- New shared-pool images should use profile-photos/synthetic-pool/* and then
-- be assigned through synthetic_photo_pool.

create or replace function public.guard_legacy_synthetic_storage_path()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null then
    return new;
  end if;

  if new.bucket = 'profile-photos'::public.media_bucket
     and new.storage_path like 'synthetic/%' then
    raise exception using message = 'Legacy synthetic/% profile-photo storage is locked. Use synthetic-pool/% and synthetic_photo_pool instead.';
  end if;

  return new;
end;
$$;

drop trigger if exists media_assets_legacy_synthetic_storage_guard on public.media_assets;
create trigger media_assets_legacy_synthetic_storage_guard
before insert or update of bucket, storage_path, deleted_at on public.media_assets
for each row
execute function public.guard_legacy_synthetic_storage_path();

create or replace function public.guard_legacy_synthetic_profile_photo_path()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null then
    return new;
  end if;

  if new.storage_path like 'synthetic/%'
     and exists (
       select 1
       from public.profiles p
       where p.user_id = new.user_id
         and p.is_synthetic_user = true
     ) then
    raise exception using message = 'Legacy synthetic/% profile-photo rows are locked. Use synthetic_photo_pool assignments instead.';
  end if;

  return new;
end;
$$;

drop trigger if exists profile_photos_legacy_synthetic_storage_guard on public.profile_photos;
create trigger profile_photos_legacy_synthetic_storage_guard
before insert or update of user_id, storage_path, deleted_at on public.profile_photos
for each row
execute function public.guard_legacy_synthetic_profile_photo_path();

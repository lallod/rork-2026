-- Allow media metadata to point at vetted external image URLs without copying
-- every preview asset into Supabase Storage.

alter table public.media_assets
  add column if not exists external_url text;

alter table public.profile_photos
  add column if not exists external_url text;

alter table public.media_assets
  alter column bucket drop not null,
  alter column storage_path drop not null;

alter table public.profile_photos
  alter column storage_path drop not null;

do $$
begin
  alter table public.media_assets
    add constraint media_assets_external_url_https
    check (external_url is null or external_url ~* '^https://');
exception when duplicate_object then null;
end $$;

do $$
begin
  alter table public.media_assets
    add constraint media_assets_storage_or_external_url
    check (
      deleted_at is not null
      or (bucket is not null and storage_path is not null)
      or external_url is not null
    );
exception when duplicate_object then null;
end $$;

do $$
begin
  alter table public.profile_photos
    add constraint profile_photos_storage_or_external_url
    check (deleted_at is not null or storage_path is not null or external_url is not null);
exception when duplicate_object then null;
end $$;

do $$
begin
  alter table public.profile_photos
    add constraint profile_photos_external_url_https
    check (external_url is null or external_url ~* '^https://');
exception when duplicate_object then null;
end $$;

create index if not exists media_assets_external_url_idx
  on public.media_assets(external_url)
  where external_url is not null and deleted_at is null;

create index if not exists profile_photos_external_url_idx
  on public.profile_photos(external_url)
  where external_url is not null and deleted_at is null;

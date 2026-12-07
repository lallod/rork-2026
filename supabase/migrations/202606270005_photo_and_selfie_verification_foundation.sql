-- Data foundation for face-photo moderation and selfie/profile verification.

do $$
begin
  alter type public.media_bucket add value if not exists 'verification-media';
exception
  when duplicate_object then null;
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'verification-media',
  'verification-media',
  false,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'image/heic']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

alter table public.profile_photos
  add column if not exists face_required boolean not null default true,
  add column if not exists rejection_reason text,
  add column if not exists reviewed_at timestamptz,
  add column if not exists reviewed_by uuid references public.profiles(user_id) on delete set null;

create table if not exists public.profile_verifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  selfie_media_asset_id uuid references public.media_assets(id) on delete set null,
  status public.moderation_status not null default 'pending',
  rejection_reason text,
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles(user_id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

alter table public.profile_verifications enable row level security;

drop policy if exists "profile_verifications_select_own_or_admin" on public.profile_verifications;
create policy "profile_verifications_select_own_or_admin" on public.profile_verifications
for select using (user_id = auth.uid() or public.is_admin());

drop policy if exists "profile_verifications_insert_own" on public.profile_verifications;
create policy "profile_verifications_insert_own" on public.profile_verifications
for insert with check (user_id = auth.uid());

drop policy if exists "profile_verifications_update_admin" on public.profile_verifications;
create policy "profile_verifications_update_admin" on public.profile_verifications
for update using (public.is_admin()) with check (public.is_admin());

drop policy if exists "storage_verification_media_insert_own" on storage.objects;
create policy "storage_verification_media_insert_own" on storage.objects
for insert with check (
  bucket_id = 'verification-media'
  and auth.uid()::text = (storage.foldername(name))[1]
);

drop policy if exists "storage_verification_media_read_own_or_admin" on storage.objects;
create policy "storage_verification_media_read_own_or_admin" on storage.objects
for select using (
  bucket_id = 'verification-media'
  and (
    auth.uid()::text = (storage.foldername(name))[1]
    or public.is_admin()
  )
);

drop policy if exists "storage_verification_media_update_admin" on storage.objects;
create policy "storage_verification_media_update_admin" on storage.objects
for update using (bucket_id = 'verification-media' and public.is_admin())
with check (bucket_id = 'verification-media' and public.is_admin());

create index if not exists profile_photos_review_queue_idx
  on public.profile_photos(status, created_at)
  where deleted_at is null and face_required = true;

create index if not exists profile_verifications_user_status_idx
  on public.profile_verifications(user_id, status, submitted_at desc)
  where deleted_at is null;

create index if not exists profile_verifications_review_queue_idx
  on public.profile_verifications(status, submitted_at)
  where deleted_at is null;

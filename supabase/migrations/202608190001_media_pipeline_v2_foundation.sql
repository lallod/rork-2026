-- Media Pipeline v2 foundation. This migration is intentionally additive:
-- all rollout flags start disabled and no existing media object is deleted.

do $$
begin
  create type public.media_variant_kind as enum ('full', 'card', 'avatar', 'blur');
exception
  when duplicate_object then null;
end $$;

do $$
begin
  create type public.profile_photo_visibility_mode as enum (
    'visible',
    'blur_until_match',
    'blur_until_approved'
  );
exception
  when duplicate_object then null;
end $$;

do $$
begin
  create type public.photo_access_request_status as enum (
    'pending',
    'approved',
    'rejected',
    'revoked',
    'cancelled'
  );
exception
  when duplicate_object then null;
end $$;

alter table public.media_assets
  add column if not exists content_sha256 text,
  add column if not exists pixel_width integer,
  add column if not exists pixel_height integer,
  add column if not exists processing_status text not null default 'legacy',
  add column if not exists processing_error text,
  add column if not exists processed_at timestamptz,
  add column if not exists metadata jsonb not null default '{}';

do $$
begin
  alter table public.media_assets
    add constraint media_assets_content_sha256_format
    check (content_sha256 is null or content_sha256 ~ '^[a-f0-9]{64}$');
exception
  when duplicate_object then null;
end $$;

do $$
begin
  alter table public.media_assets
    add constraint media_assets_pixel_dimensions_positive
    check (
      (pixel_width is null or pixel_width between 1 and 10000)
      and (pixel_height is null or pixel_height between 1 and 10000)
    );
exception
  when duplicate_object then null;
end $$;

do $$
begin
  alter table public.media_assets
    add constraint media_assets_processing_status_allowed
    check (processing_status in ('legacy', 'pending', 'processing', 'ready', 'failed'));
exception
  when duplicate_object then null;
end $$;

create table if not exists public.media_variants (
  id uuid primary key default gen_random_uuid(),
  media_asset_id uuid not null references public.media_assets(id) on delete cascade,
  kind public.media_variant_kind not null,
  bucket public.media_bucket not null,
  storage_path text,
  external_url text,
  mime_type text not null default 'image/jpeg',
  byte_size bigint not null,
  pixel_width integer not null,
  pixel_height integer not null,
  content_sha256 text,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint media_variants_location_required check (
    num_nonnulls(nullif(trim(storage_path), ''), nullif(trim(external_url), '')) = 1
  ),
  constraint media_variants_external_url_https check (
    external_url is null or external_url ~ '^https://'
  ),
  constraint media_variants_byte_size_positive check (byte_size > 0 and byte_size <= 5242880),
  constraint media_variants_pixel_dimensions_positive check (
    pixel_width between 1 and 2500 and pixel_height between 1 and 2500
  ),
  constraint media_variants_content_sha256_format check (
    content_sha256 is null or content_sha256 ~ '^[a-f0-9]{64}$'
  )
);

create unique index if not exists media_variants_active_kind_idx
  on public.media_variants(media_asset_id, kind)
  where deleted_at is null;

create unique index if not exists media_variants_active_storage_path_idx
  on public.media_variants(bucket, storage_path)
  where deleted_at is null and storage_path is not null;

create index if not exists media_variants_asset_lookup_idx
  on public.media_variants(media_asset_id, kind, created_at desc)
  where deleted_at is null;

create table if not exists public.profile_photo_privacy_settings (
  user_id uuid primary key references public.profiles(user_id) on delete cascade,
  visibility_mode public.profile_photo_visibility_mode not null default 'visible',
  protect_native_capture boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.photo_access_requests (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(user_id) on delete cascade,
  requester_id uuid not null references public.profiles(user_id) on delete cascade,
  status public.photo_access_request_status not null default 'pending',
  requested_at timestamptz not null default now(),
  responded_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint photo_access_requests_distinct_users check (owner_id <> requester_id),
  unique (owner_id, requester_id)
);

create index if not exists photo_access_requests_owner_queue_idx
  on public.photo_access_requests(owner_id, status, requested_at desc);

create index if not exists photo_access_requests_requester_idx
  on public.photo_access_requests(requester_id, updated_at desc);

create table if not exists public.photo_access_grants (
  id uuid primary key default gen_random_uuid(),
  request_id uuid references public.photo_access_requests(id) on delete set null,
  owner_id uuid not null references public.profiles(user_id) on delete cascade,
  viewer_id uuid not null references public.profiles(user_id) on delete cascade,
  granted_by uuid not null references public.profiles(user_id) on delete cascade,
  granted_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  revoke_reason text,
  constraint photo_access_grants_distinct_users check (owner_id <> viewer_id),
  constraint photo_access_grants_owner_grants check (owner_id = granted_by)
);

create unique index if not exists photo_access_grants_active_pair_idx
  on public.photo_access_grants(owner_id, viewer_id)
  where revoked_at is null;

create index if not exists photo_access_grants_viewer_idx
  on public.photo_access_grants(viewer_id, owner_id, granted_at desc)
  where revoked_at is null;

create table if not exists public.media_moderation_decisions (
  id uuid primary key default gen_random_uuid(),
  media_asset_id uuid not null references public.media_assets(id) on delete cascade,
  profile_photo_id uuid references public.profile_photos(id) on delete cascade,
  decision public.moderation_status not null,
  reason_code text,
  reason_detail text,
  reviewer_id uuid not null references public.profiles(user_id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint media_moderation_decisions_review_status check (
    decision in ('approved', 'rejected', 'hidden')
  )
);

create index if not exists media_moderation_decisions_asset_idx
  on public.media_moderation_decisions(media_asset_id, created_at desc);

create index if not exists media_moderation_decisions_photo_idx
  on public.media_moderation_decisions(profile_photo_id, created_at desc)
  where profile_photo_id is not null;

create table if not exists public.media_processing_jobs (
  id uuid primary key default gen_random_uuid(),
  media_asset_id uuid references public.media_assets(id) on delete cascade,
  owner_id uuid not null references public.profiles(user_id) on delete cascade,
  upload_id uuid not null,
  status text not null default 'pending',
  expected_variants public.media_variant_kind[] not null default array[
    'full'::public.media_variant_kind,
    'card'::public.media_variant_kind,
    'avatar'::public.media_variant_kind,
    'blur'::public.media_variant_kind
  ],
  attempt_count integer not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint media_processing_jobs_status_allowed check (
    status in ('pending', 'processing', 'completed', 'failed', 'cancelled')
  ),
  constraint media_processing_jobs_attempt_count_nonnegative check (attempt_count >= 0),
  unique (owner_id, upload_id)
);

create index if not exists media_processing_jobs_pending_idx
  on public.media_processing_jobs(status, created_at)
  where status in ('pending', 'processing', 'failed');

create table if not exists public.media_deletion_queue (
  id uuid primary key default gen_random_uuid(),
  media_asset_id uuid not null references public.media_assets(id) on delete cascade,
  requested_by uuid references public.profiles(user_id) on delete set null,
  reason text not null,
  status text not null default 'pending',
  not_before timestamptz not null default (now() + interval '14 days'),
  attempt_count integer not null default 0,
  last_error text,
  locked_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint media_deletion_queue_status_allowed check (
    status in ('pending', 'processing', 'completed', 'failed', 'cancelled')
  ),
  constraint media_deletion_queue_attempt_count_nonnegative check (attempt_count >= 0)
);

create unique index if not exists media_deletion_queue_active_asset_idx
  on public.media_deletion_queue(media_asset_id)
  where status in ('pending', 'processing', 'failed');

create index if not exists media_deletion_queue_due_idx
  on public.media_deletion_queue(status, not_before)
  where status in ('pending', 'failed');

create table if not exists public.media_storage_snapshots (
  id uuid primary key default gen_random_uuid(),
  bucket text not null,
  object_count bigint not null default 0,
  byte_size bigint not null default 0,
  orphan_count bigint not null default 0,
  orphan_byte_size bigint not null default 0,
  source text not null default 'operator',
  captured_at timestamptz not null default now(),
  constraint media_storage_snapshots_nonnegative check (
    object_count >= 0 and byte_size >= 0 and orphan_count >= 0 and orphan_byte_size >= 0
  )
);

create index if not exists media_storage_snapshots_bucket_time_idx
  on public.media_storage_snapshots(bucket, captured_at desc);

drop trigger if exists profile_photo_privacy_settings_touch_updated_at on public.profile_photo_privacy_settings;
create trigger profile_photo_privacy_settings_touch_updated_at
before update on public.profile_photo_privacy_settings
for each row execute function public.touch_updated_at();

drop trigger if exists photo_access_requests_touch_updated_at on public.photo_access_requests;
create trigger photo_access_requests_touch_updated_at
before update on public.photo_access_requests
for each row execute function public.touch_updated_at();

drop trigger if exists media_processing_jobs_touch_updated_at on public.media_processing_jobs;
create trigger media_processing_jobs_touch_updated_at
before update on public.media_processing_jobs
for each row execute function public.touch_updated_at();

drop trigger if exists media_deletion_queue_touch_updated_at on public.media_deletion_queue;
create trigger media_deletion_queue_touch_updated_at
before update on public.media_deletion_queue
for each row execute function public.touch_updated_at();

drop trigger if exists media_variants_identity_immutable_guard on public.media_variants;
create trigger media_variants_identity_immutable_guard
before update of media_asset_id, kind, bucket, storage_path, external_url on public.media_variants
for each row execute function public.guard_activity_identity_immutable(
  'media_asset_id', 'kind', 'bucket', 'storage_path', 'external_url'
);

drop trigger if exists photo_access_requests_identity_immutable_guard on public.photo_access_requests;
create trigger photo_access_requests_identity_immutable_guard
before update of owner_id, requester_id on public.photo_access_requests
for each row execute function public.guard_activity_identity_immutable('owner_id', 'requester_id');

drop trigger if exists photo_access_grants_identity_immutable_guard on public.photo_access_grants;
create trigger photo_access_grants_identity_immutable_guard
before update of owner_id, viewer_id, granted_by on public.photo_access_grants
for each row execute function public.guard_activity_identity_immutable('owner_id', 'viewer_id', 'granted_by');

alter table public.media_variants enable row level security;
alter table public.profile_photo_privacy_settings enable row level security;
alter table public.photo_access_requests enable row level security;
alter table public.photo_access_grants enable row level security;
alter table public.media_moderation_decisions enable row level security;
alter table public.media_processing_jobs enable row level security;
alter table public.media_deletion_queue enable row level security;
alter table public.media_storage_snapshots enable row level security;

drop policy if exists "media_variants_owner_or_admin_read" on public.media_variants;
create policy "media_variants_owner_or_admin_read" on public.media_variants
for select using (
  public.is_admin()
  or exists (
    select 1
    from public.media_assets asset
    where asset.id = media_variants.media_asset_id
      and asset.owner_id = (select auth.uid())
  )
);

drop policy if exists "media_variants_owner_insert" on public.media_variants;
create policy "media_variants_owner_insert" on public.media_variants
for insert with check (
  exists (
    select 1
    from public.media_assets asset
    where asset.id = media_variants.media_asset_id
      and asset.owner_id = (select auth.uid())
      and asset.bucket = media_variants.bucket
      and asset.deleted_at is null
  )
  and (
    (
      external_url is null
      and split_part(storage_path, '/', 1) = (select auth.uid())::text
    )
    or (
      public.is_admin()
      and external_url is not null
    )
  )
);

drop policy if exists "media_variants_owner_soft_delete" on public.media_variants;
create policy "media_variants_owner_soft_delete" on public.media_variants
for update using (
  public.is_admin()
  or exists (
    select 1
    from public.media_assets asset
    where asset.id = media_variants.media_asset_id
      and asset.owner_id = (select auth.uid())
  )
) with check (
  public.is_admin()
  or exists (
    select 1
    from public.media_assets asset
    where asset.id = media_variants.media_asset_id
      and asset.owner_id = (select auth.uid())
  )
);

drop policy if exists "profile_photo_privacy_owner_or_admin_read" on public.profile_photo_privacy_settings;
create policy "profile_photo_privacy_owner_or_admin_read" on public.profile_photo_privacy_settings
for select using (user_id = (select auth.uid()) or public.is_admin());

drop policy if exists "profile_photo_privacy_owner_insert" on public.profile_photo_privacy_settings;
create policy "profile_photo_privacy_owner_insert" on public.profile_photo_privacy_settings
for insert with check (user_id = (select auth.uid()));

drop policy if exists "profile_photo_privacy_owner_update" on public.profile_photo_privacy_settings;
create policy "profile_photo_privacy_owner_update" on public.profile_photo_privacy_settings
for update using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

drop policy if exists "photo_access_requests_participant_read" on public.photo_access_requests;
create policy "photo_access_requests_participant_read" on public.photo_access_requests
for select using (
  owner_id = (select auth.uid())
  or requester_id = (select auth.uid())
  or public.is_admin()
);

drop policy if exists "photo_access_grants_participant_read" on public.photo_access_grants;
create policy "photo_access_grants_participant_read" on public.photo_access_grants
for select using (
  owner_id = (select auth.uid())
  or viewer_id = (select auth.uid())
  or public.is_admin()
);

drop policy if exists "media_processing_jobs_owner_or_admin_read" on public.media_processing_jobs;
create policy "media_processing_jobs_owner_or_admin_read" on public.media_processing_jobs
for select using (owner_id = (select auth.uid()) or public.is_admin());

drop policy if exists "media_processing_jobs_owner_insert" on public.media_processing_jobs;
create policy "media_processing_jobs_owner_insert" on public.media_processing_jobs
for insert with check (
  owner_id = (select auth.uid())
  and status = 'pending'
  and (
    media_asset_id is null
    or exists (
      select 1
      from public.media_assets asset
      where asset.id = media_processing_jobs.media_asset_id
        and asset.owner_id = (select auth.uid())
        and asset.deleted_at is null
    )
  )
);

drop policy if exists "media_moderation_decisions_admin_only" on public.media_moderation_decisions;
create policy "media_moderation_decisions_admin_only" on public.media_moderation_decisions
for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "media_deletion_queue_admin_only" on public.media_deletion_queue;
create policy "media_deletion_queue_admin_only" on public.media_deletion_queue
for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "media_storage_snapshots_admin_only" on public.media_storage_snapshots;
create policy "media_storage_snapshots_admin_only" on public.media_storage_snapshots
for all using (public.is_admin()) with check (public.is_admin());

create or replace function public.has_active_match_between(first_user_id uuid, second_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.matches match_row
    where match_row.unmatched_at is null
      and (
        (match_row.user_a_id = first_user_id and match_row.user_b_id = second_user_id)
        or (match_row.user_a_id = second_user_id and match_row.user_b_id = first_user_id)
      )
  );
$$;

create or replace function public.profile_photo_access_level(
  owner_user_id uuid,
  viewer_user_id uuid default auth.uid()
)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  visibility_value public.profile_photo_visibility_mode;
begin
  if viewer_user_id is null then
    return 'none';
  end if;

  if not public.is_admin() and viewer_user_id is distinct from auth.uid() then
    raise exception 'Viewer identity must match the authenticated user.';
  end if;

  if owner_user_id = viewer_user_id or public.is_admin() then
    return 'full';
  end if;

  if not public.can_view_public_profile(owner_user_id, viewer_user_id) then
    return 'none';
  end if;

  select settings.visibility_mode
  into visibility_value
  from public.profile_photo_privacy_settings settings
  where settings.user_id = owner_user_id;

  visibility_value := coalesce(visibility_value, 'visible'::public.profile_photo_visibility_mode);

  if visibility_value = 'visible' then
    return 'full';
  end if;

  if visibility_value = 'blur_until_match'
    and public.has_active_match_between(owner_user_id, viewer_user_id) then
    return 'full';
  end if;

  if visibility_value = 'blur_until_approved'
    and exists (
      select 1
      from public.photo_access_grants grant_row
      where grant_row.owner_id = owner_user_id
        and grant_row.viewer_id = viewer_user_id
        and grant_row.revoked_at is null
        and (grant_row.expires_at is null or grant_row.expires_at > now())
    ) then
    return 'full';
  end if;

  return 'blur';
end;
$$;

create or replace function public.request_profile_photo_access(owner_user_id uuid)
returns public.photo_access_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  requester_user_id uuid := auth.uid();
  request_row public.photo_access_requests;
begin
  if requester_user_id is null then
    raise exception 'Authentication required.';
  end if;
  if owner_user_id is null or owner_user_id = requester_user_id then
    raise exception 'Choose a different visible profile.';
  end if;
  if not public.can_view_public_profile(owner_user_id, requester_user_id) then
    raise exception 'This profile is not available.';
  end if;
  if coalesce(
    (
      select settings.visibility_mode
      from public.profile_photo_privacy_settings settings
      where settings.user_id = owner_user_id
    ),
    'visible'::public.profile_photo_visibility_mode
  ) <> 'blur_until_approved' then
    raise exception 'This profile does not require photo access approval.';
  end if;

  insert into public.photo_access_requests (
    owner_id,
    requester_id,
    status,
    requested_at,
    responded_at
  ) values (
    owner_user_id,
    requester_user_id,
    'pending',
    now(),
    null
  )
  on conflict (owner_id, requester_id) do update set
    status = 'pending',
    requested_at = now(),
    responded_at = null,
    updated_at = now()
  returning * into request_row;

  return request_row;
end;
$$;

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
$$;

create or replace function public.revoke_profile_photo_access(viewer_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  owner_user_id uuid := auth.uid();
  affected_rows integer := 0;
begin
  if owner_user_id is null then
    raise exception 'Authentication required.';
  end if;

  update public.photo_access_grants
  set revoked_at = now(), revoke_reason = 'owner_revoked'
  where owner_id = owner_user_id
    and viewer_id = viewer_user_id
    and revoked_at is null;
  get diagnostics affected_rows = row_count;

  update public.photo_access_requests
  set status = 'revoked', responded_at = now(), updated_at = now()
  where owner_id = owner_user_id
    and requester_id = viewer_user_id
    and status = 'approved';

  return affected_rows > 0;
end;
$$;

create or replace function public.media_feature_enabled(target_key text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select flag.enabled
      and flag.audience in ('all', 'authenticated')
      and coalesce((flag.metadata->>'rollout_percentage')::integer, 0) > 0
    from public.feature_flags flag
    where flag.key = target_key
  ), false);
$$;

create or replace function public.guard_feature_flag_release()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  rollout_value integer;
begin
  if nullif(trim(new.key), '') is null or nullif(trim(new.label), '') is null then
    raise exception 'Feature flags require key and label.';
  end if;

  if new.metadata ? 'rollout_percentage' then
    rollout_value := (new.metadata->>'rollout_percentage')::integer;
    if rollout_value < 0 or rollout_value > 100 then
      raise exception 'Feature flag rollout_percentage must be between 0 and 100.';
    end if;
  end if;

  if new.enabled = true
    and new.key in (
      'payments_enabled',
      'push_delivery_enabled',
      'story_video_uploads',
      'media_pipeline_v2',
      'photo_blur_enabled',
      'media_moderation_pending',
      'media_cleanup_enabled'
    )
    and coalesce(new.metadata->>'production_ready', '') <> 'true' then
    raise exception 'This feature flag requires production_ready metadata before it can be enabled.';
  end if;

  return new;
end;
$$;

insert into public.feature_flags (key, label, description, enabled, audience, metadata)
values
  (
    'media_pipeline_v2',
    'Media Pipeline v2',
    'Use pre-generated full, card, avatar, and blur variants for new profile photos.',
    false,
    'authenticated',
    '{"production_ready":false,"rollout_percentage":0,"cost_mode":"pre_generated"}'::jsonb
  ),
  (
    'photo_blur_enabled',
    'Private profile photo blur',
    'Allow members to blur profile photos until match or explicit approval.',
    false,
    'authenticated',
    '{"production_ready":false,"rollout_percentage":0}'::jsonb
  ),
  (
    'media_moderation_pending',
    'Pending profile photo moderation',
    'Keep newly uploaded profile photos pending until moderator approval.',
    false,
    'authenticated',
    '{"production_ready":false,"rollout_percentage":0}'::jsonb
  ),
  (
    'media_cleanup_enabled',
    'Automated media cleanup',
    'Process due, unreferenced media deletion jobs after the safety window.',
    false,
    'authenticated',
    '{"production_ready":false,"rollout_percentage":0,"grace_days":14}'::jsonb
  )
on conflict (key) do update set
  label = excluded.label,
  description = excluded.description,
  audience = excluded.audience,
  metadata = public.feature_flags.metadata || excluded.metadata,
  updated_at = now();

revoke all on table public.media_variants from anon, authenticated;
revoke all on table public.profile_photo_privacy_settings from anon, authenticated;
revoke all on table public.photo_access_requests from anon, authenticated;
revoke all on table public.photo_access_grants from anon, authenticated;
revoke all on table public.media_moderation_decisions from anon, authenticated;
revoke all on table public.media_processing_jobs from anon, authenticated;
revoke all on table public.media_deletion_queue from anon, authenticated;
revoke all on table public.media_storage_snapshots from anon, authenticated;

grant select, insert, update on table public.media_variants to authenticated;
grant select, insert, update on table public.profile_photo_privacy_settings to authenticated;
grant select on table public.photo_access_requests to authenticated;
grant select on table public.photo_access_grants to authenticated;
grant select, insert on table public.media_processing_jobs to authenticated;
grant select, insert, update, delete on table public.media_moderation_decisions to authenticated;
grant select, insert, update, delete on table public.media_deletion_queue to authenticated;
grant select, insert, update, delete on table public.media_storage_snapshots to authenticated;

revoke all on function public.has_active_match_between(uuid, uuid) from public;
revoke all on function public.profile_photo_access_level(uuid, uuid) from public;
revoke all on function public.request_profile_photo_access(uuid) from public;
revoke all on function public.respond_profile_photo_access(uuid, boolean) from public;
revoke all on function public.revoke_profile_photo_access(uuid) from public;
revoke all on function public.media_feature_enabled(text) from public;

grant execute on function public.profile_photo_access_level(uuid, uuid) to authenticated;
grant execute on function public.request_profile_photo_access(uuid) to authenticated;
grant execute on function public.respond_profile_photo_access(uuid, boolean) to authenticated;
grant execute on function public.revoke_profile_photo_access(uuid) to authenticated;
grant execute on function public.media_feature_enabled(text) to authenticated;

notify pgrst, 'reload schema';

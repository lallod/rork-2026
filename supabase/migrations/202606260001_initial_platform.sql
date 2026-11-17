create extension if not exists pgcrypto;
create extension if not exists postgis;

do $$
begin
  create type public.user_role as enum ('member', 'service_provider', 'event_organizer', 'admin', 'super_admin');
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.profile_status as enum ('incomplete', 'active', 'hidden', 'suspended', 'deleted');
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.moderation_status as enum ('pending', 'approved', 'rejected', 'hidden', 'deleted');
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.media_bucket as enum ('profile-photos', 'post-media', 'story-media', 'service-media', 'event-media', 'reports-media');
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.kurdish_region as enum ('bakur', 'bashur', 'rojhalat', 'rojava');
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.dating_action_type as enum ('like', 'pass', 'superlike', 'undo');
exception when duplicate_object then null;
end $$;

create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  display_name text not null default '',
  gender text,
  birthday date,
  bio text,
  about text,
  occupation text[] not null default '{}',
  education text,
  interests text[] not null default '{}',
  role public.user_role not null default 'member',
  status public.profile_status not null default 'incomplete',
  profile_completed_at timestamptz,
  suspended_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_birthday_min_age check (birthday is null or birthday <= (current_date - interval '18 years')),
  constraint profiles_display_name_length check (char_length(display_name) <= 80)
);

create table if not exists public.user_locations (
  user_id uuid primary key references public.profiles(user_id) on delete cascade,
  city text,
  country text,
  latitude double precision,
  longitude double precision,
  location geography(point, 4326) generated always as (
    case
      when latitude is null or longitude is null then null
      else st_setsrid(st_makepoint(longitude, latitude), 4326)::geography
    end
  ) stored,
  source text not null default 'device',
  updated_at timestamptz not null default now(),
  constraint user_locations_latitude_range check (latitude is null or latitude between -90 and 90),
  constraint user_locations_longitude_range check (longitude is null or longitude between -180 and 180)
);

create table if not exists public.kurdish_culture_info (
  user_id uuid primary key references public.profiles(user_id) on delete cascade,
  region public.kurdish_region,
  hometown text,
  dialects text[] not null default '{}',
  culture_interests text[] not null default '{}',
  updated_at timestamptz not null default now()
);

create table if not exists public.dating_preferences (
  user_id uuid primary key references public.profiles(user_id) on delete cascade,
  min_age integer not null default 18,
  max_age integer not null default 60,
  max_distance_km integer not null default 80,
  gender_preferences text[] not null default '{}',
  region_preferences public.kurdish_region[] not null default '{}',
  relationship_intent text,
  lifestyle_interests text[] not null default '{}',
  updated_at timestamptz not null default now(),
  constraint dating_preferences_age_range check (min_age >= 18 and max_age between min_age and 100),
  constraint dating_preferences_distance_range check (max_distance_km between 1 and 10000)
);

create table if not exists public.media_assets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(user_id) on delete cascade,
  bucket public.media_bucket not null,
  storage_path text not null,
  mime_type text,
  byte_size bigint,
  status public.moderation_status not null default 'pending',
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (bucket, storage_path)
);

create table if not exists public.profile_photos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  media_asset_id uuid references public.media_assets(id) on delete set null,
  storage_path text not null,
  sort_order integer not null default 0,
  is_primary boolean not null default false,
  status public.moderation_status not null default 'pending',
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create unique index if not exists profile_photos_one_primary_idx
  on public.profile_photos(user_id)
  where is_primary and deleted_at is null;

create table if not exists public.blocks (
  id uuid primary key default gen_random_uuid(),
  blocker_id uuid not null references public.profiles(user_id) on delete cascade,
  blocked_id uuid not null references public.profiles(user_id) on delete cascade,
  reason text,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (blocker_id, blocked_id)
);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid references public.profiles(user_id) on delete set null,
  target_user_id uuid references public.profiles(user_id) on delete set null,
  target_type text not null,
  target_id uuid,
  reason text not null,
  details text,
  status public.moderation_status not null default 'pending',
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(user_id) on delete cascade,
  body text not null,
  hashtags text[] not null default '{}',
  status public.moderation_status not null default 'approved',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  author_id uuid not null references public.profiles(user_id) on delete cascade,
  body text not null,
  status public.moderation_status not null default 'approved',
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.post_reactions (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  reaction text not null default 'like',
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.stories (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(user_id) on delete cascade,
  media_asset_id uuid references public.media_assets(id) on delete set null,
  caption text,
  expires_at timestamptz not null default (now() + interval '24 hours'),
  status public.moderation_status not null default 'approved',
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.story_views (
  story_id uuid not null references public.stories(id) on delete cascade,
  viewer_id uuid not null references public.profiles(user_id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (story_id, viewer_id)
);

create table if not exists public.dating_actions (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references public.profiles(user_id) on delete cascade,
  target_id uuid not null references public.profiles(user_id) on delete cascade,
  action public.dating_action_type not null,
  created_at timestamptz not null default now()
);

create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  user_a_id uuid not null references public.profiles(user_id) on delete cascade,
  user_b_id uuid not null references public.profiles(user_id) on delete cascade,
  created_at timestamptz not null default now(),
  unmatched_at timestamptz,
  constraint matches_distinct_users check (user_a_id <> user_b_id),
  unique (user_a_id, user_b_id)
);

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  match_id uuid references public.matches(id) on delete set null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(user_id) on delete cascade,
  body text not null,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.message_requests (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(user_id) on delete cascade,
  receiver_id uuid not null references public.profiles(user_id) on delete cascade,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (sender_id, receiver_id)
);

create table if not exists public.service_providers (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(user_id) on delete cascade,
  display_name text not null,
  bio text,
  status public.moderation_status not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.service_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references public.service_providers(id) on delete cascade,
  category_id uuid references public.service_categories(id) on delete set null,
  title text not null,
  description text,
  price_label text,
  location_label text,
  status public.moderation_status not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.service_gallery (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null references public.services(id) on delete cascade,
  media_asset_id uuid references public.media_assets(id) on delete set null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.service_reviews (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null references public.services(id) on delete cascade,
  reviewer_id uuid not null references public.profiles(user_id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  body text,
  status public.moderation_status not null default 'approved',
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (service_id, reviewer_id)
);

create table if not exists public.service_contacts (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null references public.services(id) on delete cascade,
  requester_id uuid not null references public.profiles(user_id) on delete cascade,
  message text,
  created_at timestamptz not null default now()
);

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  organizer_id uuid not null references public.profiles(user_id) on delete cascade,
  title text not null,
  description text,
  starts_at timestamptz not null,
  ends_at timestamptz,
  city text,
  country text,
  latitude double precision,
  longitude double precision,
  status public.moderation_status not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.event_rsvps (
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  status text not null default 'going',
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);

create table if not exists public.questions (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(user_id) on delete cascade,
  title text not null,
  body text not null,
  status public.moderation_status not null default 'approved',
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.answers (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions(id) on delete cascade,
  author_id uuid not null references public.profiles(user_id) on delete cascade,
  body text not null,
  status public.moderation_status not null default 'approved',
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.saved_items (
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  item_type text not null,
  item_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (user_id, item_type, item_id)
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  type text not null,
  title text not null,
  body text,
  data jsonb not null default '{}',
  read_at timestamptz,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.push_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  expo_push_token text not null unique,
  platform text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  disabled_at timestamptz
);

create table if not exists public.memberships (
  user_id uuid primary key references public.profiles(user_id) on delete cascade,
  tier text not null default 'free',
  status text not null default 'inactive',
  provider text,
  provider_customer_id text,
  current_period_end timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.payment_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(user_id) on delete set null,
  provider text not null,
  provider_reference text,
  purpose text not null,
  status text not null default 'pending',
  amount_cents integer,
  currency text,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.admin_actions (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid references public.profiles(user_id) on delete set null,
  action text not null,
  target_type text,
  target_id uuid,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.create_profile_for_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (user_id, email, display_name, status)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'display_name', new.raw_user_meta_data->>'full_name', split_part(coalesce(new.email, ''), '@', 1)),
    'incomplete'
  )
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_create_profile on auth.users;
create trigger on_auth_user_created_create_profile
after insert on auth.users
for each row execute function public.create_profile_for_new_auth_user();

create or replace function public.current_user_role()
returns public.user_role
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select role from public.profiles where user_id = auth.uid()), 'member'::public.user_role);
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.current_user_role() in ('admin'::public.user_role, 'super_admin'::public.user_role);
$$;

create or replace function public.is_active_profile(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where user_id = target_user_id
      and status = 'active'
      and profile_completed_at is not null
      and deleted_at is null
  );
$$;

create or replace function public.has_block_between(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.blocks
    where deleted_at is null
      and ((blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a))
  );
$$;

create or replace function public.prevent_profile_role_escalation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role is distinct from old.role and auth.role() <> 'service_role' and not public.is_admin() then
    raise exception 'Only admins can change profile roles';
  end if;
  return new;
end;
$$;

drop trigger if exists prevent_profile_role_escalation_trigger on public.profiles;
create trigger prevent_profile_role_escalation_trigger
before update on public.profiles
for each row execute function public.prevent_profile_role_escalation();

create index if not exists profiles_active_idx on public.profiles(status, profile_completed_at) where deleted_at is null;
create index if not exists user_locations_location_idx on public.user_locations using gist(location);
create index if not exists media_assets_owner_idx on public.media_assets(owner_id) where deleted_at is null;
create index if not exists posts_author_idx on public.posts(author_id) where deleted_at is null;
create index if not exists posts_hashtags_idx on public.posts using gin(hashtags);
create index if not exists dating_actions_actor_target_idx on public.dating_actions(actor_id, target_id, created_at desc);
create index if not exists messages_conversation_idx on public.messages(conversation_id, created_at desc) where deleted_at is null;
create index if not exists notifications_user_idx on public.notifications(user_id, created_at desc) where deleted_at is null;
create index if not exists services_category_idx on public.services(category_id, status) where deleted_at is null;
create index if not exists events_starts_at_idx on public.events(starts_at, status) where deleted_at is null;
create index if not exists reports_status_idx on public.reports(status, created_at desc);

alter table public.profiles enable row level security;
alter table public.user_locations enable row level security;
alter table public.kurdish_culture_info enable row level security;
alter table public.dating_preferences enable row level security;
alter table public.media_assets enable row level security;
alter table public.profile_photos enable row level security;
alter table public.blocks enable row level security;
alter table public.reports enable row level security;
alter table public.posts enable row level security;
alter table public.post_comments enable row level security;
alter table public.post_reactions enable row level security;
alter table public.stories enable row level security;
alter table public.story_views enable row level security;
alter table public.dating_actions enable row level security;
alter table public.matches enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;
alter table public.message_requests enable row level security;
alter table public.service_providers enable row level security;
alter table public.service_categories enable row level security;
alter table public.services enable row level security;
alter table public.service_gallery enable row level security;
alter table public.service_reviews enable row level security;
alter table public.service_contacts enable row level security;
alter table public.events enable row level security;
alter table public.event_rsvps enable row level security;
alter table public.questions enable row level security;
alter table public.answers enable row level security;
alter table public.saved_items enable row level security;
alter table public.notifications enable row level security;
alter table public.push_devices enable row level security;
alter table public.memberships enable row level security;
alter table public.payment_transactions enable row level security;
alter table public.admin_actions enable row level security;

drop policy if exists "profiles_select_visible" on public.profiles;
create policy "profiles_select_visible" on public.profiles
for select using (
  user_id = auth.uid()
  or public.is_admin()
  or (status = 'active' and profile_completed_at is not null and deleted_at is null and not public.has_block_between(auth.uid(), user_id))
);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
for update using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
for insert with check (user_id = auth.uid());

drop policy if exists "own_or_admin_select_user_locations" on public.user_locations;
create policy "own_or_admin_select_user_locations" on public.user_locations
for select using (user_id = auth.uid() or public.is_admin() or public.is_active_profile(user_id));

drop policy if exists "own_manage_user_locations" on public.user_locations;
create policy "own_manage_user_locations" on public.user_locations
for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "own_or_admin_culture" on public.kurdish_culture_info;
create policy "own_or_admin_culture" on public.kurdish_culture_info
for all using (user_id = auth.uid() or public.is_admin()) with check (user_id = auth.uid() or public.is_admin());

drop policy if exists "own_or_admin_dating_preferences" on public.dating_preferences;
create policy "own_or_admin_dating_preferences" on public.dating_preferences
for all using (user_id = auth.uid() or public.is_admin()) with check (user_id = auth.uid() or public.is_admin());

drop policy if exists "media_select_visible" on public.media_assets;
create policy "media_select_visible" on public.media_assets
for select using (owner_id = auth.uid() or public.is_admin() or (status = 'approved' and deleted_at is null and public.is_active_profile(owner_id)));

drop policy if exists "media_insert_own" on public.media_assets;
create policy "media_insert_own" on public.media_assets
for insert with check (owner_id = auth.uid());

drop policy if exists "profile_photos_select_visible" on public.profile_photos;
create policy "profile_photos_select_visible" on public.profile_photos
for select using (user_id = auth.uid() or public.is_admin() or (status = 'approved' and deleted_at is null and public.is_active_profile(user_id)));

drop policy if exists "profile_photos_manage_own" on public.profile_photos;
create policy "profile_photos_manage_own" on public.profile_photos
for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "blocks_manage_own" on public.blocks;
create policy "blocks_manage_own" on public.blocks
for all using (blocker_id = auth.uid() or public.is_admin()) with check (blocker_id = auth.uid() or public.is_admin());

drop policy if exists "reports_insert_own" on public.reports;
create policy "reports_insert_own" on public.reports
for insert with check (reporter_id = auth.uid());

drop policy if exists "reports_admin_read" on public.reports;
create policy "reports_admin_read" on public.reports
for select using (public.is_admin());

drop policy if exists "posts_select_visible" on public.posts;
create policy "posts_select_visible" on public.posts
for select using (public.is_admin() or (status = 'approved' and deleted_at is null and public.is_active_profile(author_id) and not public.has_block_between(auth.uid(), author_id)));

drop policy if exists "posts_manage_own" on public.posts;
create policy "posts_manage_own" on public.posts
for all using (author_id = auth.uid()) with check (author_id = auth.uid());

drop policy if exists "comments_select_visible" on public.post_comments;
create policy "comments_select_visible" on public.post_comments
for select using (public.is_admin() or (status = 'approved' and deleted_at is null and public.is_active_profile(author_id)));

drop policy if exists "comments_manage_own" on public.post_comments;
create policy "comments_manage_own" on public.post_comments
for all using (author_id = auth.uid()) with check (author_id = auth.uid());

drop policy if exists "reactions_manage_own" on public.post_reactions;
create policy "reactions_manage_own" on public.post_reactions
for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "stories_select_visible" on public.stories;
create policy "stories_select_visible" on public.stories
for select using (public.is_admin() or (status = 'approved' and deleted_at is null and expires_at > now() and public.is_active_profile(author_id)));

drop policy if exists "stories_manage_own" on public.stories;
create policy "stories_manage_own" on public.stories
for all using (author_id = auth.uid()) with check (author_id = auth.uid());

drop policy if exists "story_views_manage_own" on public.story_views;
create policy "story_views_manage_own" on public.story_views
for all using (viewer_id = auth.uid()) with check (viewer_id = auth.uid());

drop policy if exists "dating_actions_manage_own" on public.dating_actions;
create policy "dating_actions_manage_own" on public.dating_actions
for all using (actor_id = auth.uid()) with check (actor_id = auth.uid() and not public.has_block_between(actor_id, target_id));

drop policy if exists "matches_select_member" on public.matches;
create policy "matches_select_member" on public.matches
for select using (public.is_admin() or auth.uid() in (user_a_id, user_b_id));

drop policy if exists "conversation_members_select_own" on public.conversation_members;
create policy "conversation_members_select_own" on public.conversation_members
for select using (user_id = auth.uid() or public.is_admin());

drop policy if exists "conversations_select_member" on public.conversations;
create policy "conversations_select_member" on public.conversations
for select using (public.is_admin() or exists (select 1 from public.conversation_members cm where cm.conversation_id = id and cm.user_id = auth.uid()));

drop policy if exists "messages_select_member" on public.messages;
create policy "messages_select_member" on public.messages
for select using (public.is_admin() or exists (select 1 from public.conversation_members cm where cm.conversation_id = conversation_id and cm.user_id = auth.uid()));

drop policy if exists "messages_insert_member" on public.messages;
create policy "messages_insert_member" on public.messages
for insert with check (sender_id = auth.uid() and exists (select 1 from public.conversation_members cm where cm.conversation_id = conversation_id and cm.user_id = auth.uid()));

drop policy if exists "message_requests_manage_related" on public.message_requests;
create policy "message_requests_manage_related" on public.message_requests
for all using (auth.uid() in (sender_id, receiver_id) or public.is_admin()) with check (auth.uid() in (sender_id, receiver_id) or public.is_admin());

drop policy if exists "service_categories_read" on public.service_categories;
create policy "service_categories_read" on public.service_categories
for select using (true);

drop policy if exists "service_providers_read_visible" on public.service_providers;
create policy "service_providers_read_visible" on public.service_providers
for select using (public.is_admin() or owner_id = auth.uid() or (status = 'approved' and deleted_at is null));

drop policy if exists "service_providers_manage_own" on public.service_providers;
create policy "service_providers_manage_own" on public.service_providers
for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists "services_read_visible" on public.services;
create policy "services_read_visible" on public.services
for select using (public.is_admin() or status = 'approved' and deleted_at is null);

drop policy if exists "services_manage_provider_owner" on public.services;
create policy "services_manage_provider_owner" on public.services
for all using (exists (select 1 from public.service_providers sp where sp.id = provider_id and sp.owner_id = auth.uid()))
with check (exists (select 1 from public.service_providers sp where sp.id = provider_id and sp.owner_id = auth.uid()));

drop policy if exists "service_gallery_read_visible" on public.service_gallery;
create policy "service_gallery_read_visible" on public.service_gallery
for select using (
  public.is_admin()
  or exists (
    select 1 from public.services s
    where s.id = service_id
      and s.status = 'approved'
      and s.deleted_at is null
  )
);

drop policy if exists "service_gallery_manage_provider_owner" on public.service_gallery;
create policy "service_gallery_manage_provider_owner" on public.service_gallery
for all using (
  exists (
    select 1 from public.services s
    join public.service_providers sp on sp.id = s.provider_id
    where s.id = service_id and sp.owner_id = auth.uid()
  )
)
with check (
  exists (
    select 1 from public.services s
    join public.service_providers sp on sp.id = s.provider_id
    where s.id = service_id and sp.owner_id = auth.uid()
  )
);

drop policy if exists "service_reviews_read_visible" on public.service_reviews;
create policy "service_reviews_read_visible" on public.service_reviews
for select using (public.is_admin() or (status = 'approved' and deleted_at is null));

drop policy if exists "service_reviews_manage_own" on public.service_reviews;
create policy "service_reviews_manage_own" on public.service_reviews
for all using (reviewer_id = auth.uid()) with check (reviewer_id = auth.uid());

drop policy if exists "service_contacts_insert_own" on public.service_contacts;
create policy "service_contacts_insert_own" on public.service_contacts
for insert with check (requester_id = auth.uid());

drop policy if exists "service_contacts_select_related" on public.service_contacts;
create policy "service_contacts_select_related" on public.service_contacts
for select using (
  requester_id = auth.uid()
  or public.is_admin()
  or exists (
    select 1 from public.services s
    join public.service_providers sp on sp.id = s.provider_id
    where s.id = service_id and sp.owner_id = auth.uid()
  )
);

drop policy if exists "events_read_visible" on public.events;
create policy "events_read_visible" on public.events
for select using (public.is_admin() or organizer_id = auth.uid() or (status = 'approved' and deleted_at is null));

drop policy if exists "events_manage_own" on public.events;
create policy "events_manage_own" on public.events
for all using (organizer_id = auth.uid()) with check (organizer_id = auth.uid());

drop policy if exists "event_rsvps_manage_own" on public.event_rsvps;
create policy "event_rsvps_manage_own" on public.event_rsvps
for all using (user_id = auth.uid() or public.is_admin()) with check (user_id = auth.uid() or public.is_admin());

drop policy if exists "questions_read_visible" on public.questions;
create policy "questions_read_visible" on public.questions
for select using (public.is_admin() or (status = 'approved' and deleted_at is null));

drop policy if exists "questions_manage_own" on public.questions;
create policy "questions_manage_own" on public.questions
for all using (author_id = auth.uid()) with check (author_id = auth.uid());

drop policy if exists "answers_read_visible" on public.answers;
create policy "answers_read_visible" on public.answers
for select using (public.is_admin() or (status = 'approved' and deleted_at is null));

drop policy if exists "answers_manage_own" on public.answers;
create policy "answers_manage_own" on public.answers
for all using (author_id = auth.uid()) with check (author_id = auth.uid());

drop policy if exists "saved_items_manage_own" on public.saved_items;
create policy "saved_items_manage_own" on public.saved_items
for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "notifications_manage_own" on public.notifications;
create policy "notifications_manage_own" on public.notifications
for all using (user_id = auth.uid() or public.is_admin()) with check (user_id = auth.uid() or public.is_admin());

drop policy if exists "push_devices_manage_own" on public.push_devices;
create policy "push_devices_manage_own" on public.push_devices
for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "memberships_select_own_or_admin" on public.memberships;
create policy "memberships_select_own_or_admin" on public.memberships
for select using (user_id = auth.uid() or public.is_admin());

drop policy if exists "payments_select_own_or_admin" on public.payment_transactions;
create policy "payments_select_own_or_admin" on public.payment_transactions
for select using (user_id = auth.uid() or public.is_admin());

drop policy if exists "admin_actions_admin_only" on public.admin_actions;
create policy "admin_actions_admin_only" on public.admin_actions
for select using (public.is_admin());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('profile-photos', 'profile-photos', true, 10485760, array['image/jpeg', 'image/png', 'image/webp']),
  ('post-media', 'post-media', true, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'video/mp4']),
  ('story-media', 'story-media', true, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'video/mp4']),
  ('service-media', 'service-media', true, 10485760, array['image/jpeg', 'image/png', 'image/webp']),
  ('event-media', 'event-media', true, 10485760, array['image/jpeg', 'image/png', 'image/webp']),
  ('reports-media', 'reports-media', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "storage_public_read_app_media" on storage.objects;
create policy "storage_public_read_app_media" on storage.objects
for select using (bucket_id in ('profile-photos', 'post-media', 'story-media', 'service-media', 'event-media'));

drop policy if exists "storage_user_insert_own_folder" on storage.objects;
create policy "storage_user_insert_own_folder" on storage.objects
for insert with check (
  auth.uid() is not null
  and bucket_id in ('profile-photos', 'post-media', 'story-media', 'service-media', 'event-media', 'reports-media')
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "storage_user_update_own_folder" on storage.objects;
create policy "storage_user_update_own_folder" on storage.objects
for update using ((storage.foldername(name))[1] = auth.uid()::text)
with check ((storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "storage_user_delete_own_folder" on storage.objects;
create policy "storage_user_delete_own_folder" on storage.objects
for delete using ((storage.foldername(name))[1] = auth.uid()::text);

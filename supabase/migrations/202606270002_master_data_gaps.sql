-- Master data gap migration for the Supabase-only KurdLove platform.
-- This migration is intentionally additive. It does not reset or delete data.

create extension if not exists postgis;

do $$
begin
  create type public.profile_visibility as enum ('everyone', 'premium', 'none');
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.message_kind as enum ('text', 'voice', 'image', 'gif', 'shared');
exception when duplicate_object then null;
end $$;

do $$
begin
  create type public.service_listing_status as enum ('draft', 'pending_payment', 'pending_review', 'active', 'rejected', 'expired', 'cancelled');
exception when duplicate_object then null;
end $$;

alter table public.profiles
  add column if not exists profile_visibility public.profile_visibility not null default 'everyone',
  add column if not exists verification_status text not null default 'unverified',
  add column if not exists verified_at timestamptz,
  add column if not exists online boolean not null default false,
  add column if not exists last_active_at timestamptz,
  add column if not exists zodiac_sign text,
  add column if not exists personality_type text,
  add column if not exists onboarding_step text not null default 'about',
  add column if not exists onboarding_draft jsonb not null default '{}',
  add column if not exists onboarding_updated_at timestamptz,
  add column if not exists completion_score integer not null default 0;

do $$
begin
  alter table public.profiles
    add constraint profiles_completion_score_range check (completion_score between 0 and 100);
exception when duplicate_object then null;
end $$;

alter table public.kurdish_culture_info
  add column if not exists dialect text,
  add column if not exists tribe text,
  add column if not exists traditional_dance text[] not null default '{}',
  add column if not exists favorite_kurdish_food text[] not null default '{}',
  add column if not exists favorite_kurdish_music text[] not null default '{}',
  add column if not exists kurdish_values text[] not null default '{}',
  add column if not exists kurdish_heroes text[] not null default '{}',
  add column if not exists mother_tongue_level text not null default 'learning',
  add column if not exists other_languages text[] not null default '{}',
  add column if not exists diaspora_generation text,
  add column if not exists newroz_celebration text,
  add column if not exists connection_to_homeland text;

alter table public.dating_preferences
  add column if not exists looking_for text not null default 'open',
  add column if not exists relationship_status text not null default 'single',
  add column if not exists height_cm integer,
  add column if not exists height_label text,
  add column if not exists body_type text,
  add column if not exists smoking text not null default 'never',
  add column if not exists drinking text not null default 'never',
  add column if not exists religion text,
  add column if not exists religious_level text not null default 'cultural',
  add column if not exists wants_children text not null default 'maybe',
  add column if not exists family_oriented boolean not null default false,
  add column if not exists love_language text,
  add column if not exists dealbreakers text[] not null default '{}',
  add column if not exists ideal_date text,
  add column if not exists green_flags text[] not null default '{}';

do $$
begin
  alter table public.dating_preferences
    add constraint dating_preferences_height_range check (height_cm is null or height_cm between 90 and 260);
exception when duplicate_object then null;
end $$;

create table if not exists public.user_settings (
  user_id uuid primary key references public.profiles(user_id) on delete cascade,
  app_language text not null default 'en',
  city text,
  country text,
  profile_visibility public.profile_visibility not null default 'everyone',
  age_min integer not null default 18,
  age_max integer not null default 60,
  distance_km integer not null default 80,
  gender_preference text,
  relationship_intent text,
  region_preference public.kurdish_region,
  verified_only boolean not null default false,
  online_only boolean not null default false,
  with_photos_only boolean not null default false,
  notification_preferences jsonb not null default '{"Push":true,"Email":false,"Sounds":true,"Read receipts":true,"Online status":true}',
  privacy_preferences jsonb not null default '{}',
  updated_at timestamptz not null default now(),
  constraint user_settings_age_range check (age_min >= 18 and age_max between age_min and 100),
  constraint user_settings_distance_range check (distance_km between 1 and 10000)
);

create table if not exists public.profile_follows (
  follower_id uuid not null references public.profiles(user_id) on delete cascade,
  followed_id uuid not null references public.profiles(user_id) on delete cascade,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (follower_id, followed_id),
  constraint profile_follows_distinct_users check (follower_id <> followed_id)
);

create table if not exists public.profile_connections (
  requester_id uuid not null references public.profiles(user_id) on delete cascade,
  receiver_id uuid not null references public.profiles(user_id) on delete cascade,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (requester_id, receiver_id),
  constraint profile_connections_distinct_users check (requester_id <> receiver_id)
);

create table if not exists public.profile_hides (
  viewer_id uuid not null references public.profiles(user_id) on delete cascade,
  hidden_user_id uuid not null references public.profiles(user_id) on delete cascade,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (viewer_id, hidden_user_id)
);

alter table public.posts
  add column if not exists visibility text not null default 'public',
  add column if not exists mood text,
  add column if not exists post_type text not null default 'status',
  add column if not exists city text,
  add column if not exists country text,
  add column if not exists language text,
  add column if not exists location_label text,
  add column if not exists latitude double precision,
  add column if not exists longitude double precision;

alter table public.posts
  add column if not exists location geography(point, 4326) generated always as (
    case
      when latitude is null or longitude is null then null
      else st_setsrid(st_makepoint(longitude, latitude), 4326)::geography
    end
  ) stored;

create table if not exists public.post_media (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  media_asset_id uuid references public.media_assets(id) on delete set null,
  storage_path text,
  media_url text,
  media_type text not null default 'image',
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.post_hides (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.post_comment_reactions (
  comment_id uuid not null references public.post_comments(id) on delete cascade,
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  reaction text not null default 'like',
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id)
);

create table if not exists public.story_reactions (
  story_id uuid not null references public.stories(id) on delete cascade,
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  reaction text not null default 'like',
  created_at timestamptz not null default now(),
  primary key (story_id, user_id)
);

alter table public.messages
  add column if not exists message_type public.message_kind not null default 'text',
  add column if not exists media_asset_id uuid references public.media_assets(id) on delete set null,
  add column if not exists media_uri text,
  add column if not exists shared_entity_type text,
  add column if not exists shared_entity_id uuid,
  add column if not exists shared_entity_title text,
  add column if not exists shared_entity_image text,
  add column if not exists shared_entity_meta jsonb not null default '{}',
  add column if not exists delivered_at timestamptz;

create table if not exists public.message_read_receipts (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

create table if not exists public.message_attachments (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages(id) on delete cascade,
  media_asset_id uuid references public.media_assets(id) on delete set null,
  storage_path text,
  media_url text,
  media_type text not null default 'image',
  duration_ms integer,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

alter table public.service_categories
  add column if not exists subcategories text[] not null default '{}',
  add column if not exists audience text not null default 'everyone',
  add column if not exists icon text;

alter table public.service_providers
  add column if not exists business_name text,
  add column if not exists category text,
  add column if not exists subcategories text[] not null default '{}',
  add column if not exists location_label text,
  add column if not exists city text,
  add column if not exists country text,
  add column if not exists latitude double precision,
  add column if not exists longitude double precision,
  add column if not exists price_indication text,
  add column if not exists tags text[] not null default '{}',
  add column if not exists profile_media_asset_id uuid references public.media_assets(id) on delete set null,
  add column if not exists cover_media_asset_id uuid references public.media_assets(id) on delete set null,
  add column if not exists approved_at timestamptz,
  add column if not exists suspended_at timestamptz;

alter table public.service_providers
  add column if not exists location geography(point, 4326) generated always as (
    case
      when latitude is null or longitude is null then null
      else st_setsrid(st_makepoint(longitude, latitude), 4326)::geography
    end
  ) stored;

alter table public.services
  add column if not exists duration_label text,
  add column if not exists tags text[] not null default '{}',
  add column if not exists sort_order integer not null default 0;

create table if not exists public.service_offerings (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references public.service_providers(id) on delete cascade,
  service_id uuid references public.services(id) on delete cascade,
  name text not null,
  description text,
  price_label text,
  duration_label text,
  sort_order integer not null default 0,
  status public.moderation_status not null default 'approved',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.service_listings (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references public.service_providers(id) on delete cascade,
  listing_period text not null default 'month',
  status public.service_listing_status not null default 'draft',
  payment_transaction_id uuid references public.payment_transactions(id) on delete set null,
  starts_at timestamptz,
  expires_at timestamptz,
  activated_at timestamptz,
  cancelled_at timestamptz,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.events
  add column if not exists category text,
  add column if not exists language text,
  add column if not exists venue_name text,
  add column if not exists address text,
  add column if not exists cover_media_asset_id uuid references public.media_assets(id) on delete set null,
  add column if not exists cover_image_url text,
  add column if not exists capacity integer,
  add column if not exists ticket_url text,
  add column if not exists external_url text,
  add column if not exists visibility text not null default 'public';

do $$
begin
  alter table public.events
    add constraint events_capacity_positive check (capacity is null or capacity > 0);
exception when duplicate_object then null;
end $$;

alter table public.questions
  add column if not exists category text,
  add column if not exists city text,
  add column if not exists country text,
  add column if not exists language text,
  add column if not exists is_anonymous boolean not null default false,
  add column if not exists visibility text not null default 'public';

alter table public.answers
  add column if not exists is_best_answer boolean not null default false;

create table if not exists public.answer_reactions (
  answer_id uuid not null references public.answers(id) on delete cascade,
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  reaction text not null default 'like',
  created_at timestamptz not null default now(),
  primary key (answer_id, user_id)
);

alter table public.reports
  add column if not exists evidence_media_asset_ids uuid[] not null default '{}',
  add column if not exists resolution_note text,
  add column if not exists resolved_by uuid references public.profiles(user_id) on delete set null;

create table if not exists public.moderation_status_events (
  id uuid primary key default gen_random_uuid(),
  target_type text not null,
  target_id uuid not null,
  previous_status text,
  next_status text not null,
  actor_id uuid references public.profiles(user_id) on delete set null,
  reason text,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create table if not exists public.payment_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  provider_event_id text not null,
  event_type text not null,
  payload jsonb not null default '{}',
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (provider, provider_event_id)
);

create table if not exists public.onboarding_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  step text not null,
  status text not null default 'saved',
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create or replace function public.profile_meets_minimum_completion(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.user_id = target_user_id
      and p.status = 'active'
      and p.profile_completed_at is not null
      and p.deleted_at is null
      and char_length(trim(coalesce(p.display_name, ''))) >= 2
      and p.birthday is not null
      and p.birthday <= (current_date - interval '18 years')
      and char_length(trim(coalesce(p.gender, ''))) >= 1
      and char_length(trim(coalesce(p.bio, ''))) >= 12
      and array_length(p.interests, 1) >= 3
      and exists (
        select 1
        from public.profile_photos pp
        where pp.user_id = p.user_id
          and pp.deleted_at is null
          and pp.status in ('pending', 'approved')
      )
      and exists (
        select 1
        from public.user_locations ul
        where ul.user_id = p.user_id
          and char_length(trim(coalesce(ul.city, ''))) >= 2
          and char_length(trim(coalesce(ul.country, ''))) >= 2
      )
  );
$$;

create or replace function public.prevent_preview_paid_activation()
returns trigger
language plpgsql
as $$
begin
  if new.purpose = 'service_listing_preview' and new.status <> 'pending' then
    raise exception 'Preview service-listing payment transactions must remain pending';
  end if;

  if new.purpose = 'membership_restore' and new.status not in ('pending', 'succeeded', 'failed', 'cancelled', 'refunded') then
    raise exception 'Membership restore payment transactions must use supported payment status values';
  end if;

  return new;
end;
$$;

drop trigger if exists payment_transactions_preview_guard on public.payment_transactions;
create trigger payment_transactions_preview_guard
before insert or update on public.payment_transactions
for each row execute function public.prevent_preview_paid_activation();

create or replace function public.prevent_unpaid_service_listing_activation()
returns trigger
language plpgsql
as $$
declare
  payment_status text;
begin
  if new.status = 'active' then
    if new.payment_transaction_id is null then
      raise exception 'Service listing rows must stay inactive and unstarted until listing payment succeeds';
    end if;

    select pt.status into payment_status
    from public.payment_transactions pt
    where pt.id = new.payment_transaction_id
      and pt.purpose in ('service_listing', 'service_listing_renewal');

    if payment_status is distinct from 'succeeded' then
      raise exception 'Service listing rows must stay inactive and unstarted until listing payment succeeds';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists service_listings_payment_guard on public.service_listings;
create trigger service_listings_payment_guard
before insert or update on public.service_listings
for each row execute function public.prevent_unpaid_service_listing_activation();

create index if not exists profiles_active_visibility_idx
  on public.profiles(status, profile_visibility, profile_completed_at)
  where deleted_at is null;

create index if not exists profiles_last_active_idx on public.profiles(last_active_at desc);
create index if not exists user_settings_city_idx on public.user_settings(city, country);
create index if not exists profile_follows_followed_idx on public.profile_follows(followed_id) where deleted_at is null;
create index if not exists profile_connections_receiver_idx on public.profile_connections(receiver_id, status) where deleted_at is null;
create index if not exists profile_hides_hidden_user_idx on public.profile_hides(hidden_user_id) where deleted_at is null;
create index if not exists posts_location_idx on public.posts using gist(location);
create index if not exists posts_city_country_idx on public.posts(city, country);
create index if not exists post_media_post_idx on public.post_media(post_id, sort_order) where deleted_at is null;
create index if not exists post_hides_user_idx on public.post_hides(user_id);
create index if not exists post_comment_reactions_user_idx on public.post_comment_reactions(user_id);
create index if not exists story_reactions_user_idx on public.story_reactions(user_id);
create index if not exists messages_shared_entity_idx on public.messages(shared_entity_type, shared_entity_id);
create index if not exists message_read_receipts_user_idx on public.message_read_receipts(user_id);
create index if not exists message_attachments_message_idx on public.message_attachments(message_id) where deleted_at is null;
create index if not exists service_providers_location_idx on public.service_providers using gist(location);
create index if not exists service_providers_tags_idx on public.service_providers using gin(tags);
create index if not exists service_offerings_provider_idx on public.service_offerings(provider_id, sort_order) where deleted_at is null;
create index if not exists service_listings_provider_status_idx on public.service_listings(provider_id, status);
create index if not exists events_category_city_idx on public.events(category, city);
create index if not exists questions_category_city_idx on public.questions(category, city);
create index if not exists answer_reactions_user_idx on public.answer_reactions(user_id);
create index if not exists moderation_status_events_target_idx on public.moderation_status_events(target_type, target_id, created_at desc);
create index if not exists onboarding_events_user_idx on public.onboarding_events(user_id, created_at desc);

alter table public.user_settings enable row level security;
alter table public.profile_follows enable row level security;
alter table public.profile_connections enable row level security;
alter table public.profile_hides enable row level security;
alter table public.post_media enable row level security;
alter table public.post_hides enable row level security;
alter table public.post_comment_reactions enable row level security;
alter table public.story_reactions enable row level security;
alter table public.message_read_receipts enable row level security;
alter table public.message_attachments enable row level security;
alter table public.service_offerings enable row level security;
alter table public.service_listings enable row level security;
alter table public.answer_reactions enable row level security;
alter table public.moderation_status_events enable row level security;
alter table public.payment_events enable row level security;
alter table public.onboarding_events enable row level security;

drop policy if exists "user_settings_manage_own" on public.user_settings;
create policy "user_settings_manage_own" on public.user_settings
for all using (user_id = auth.uid() or public.is_admin()) with check (user_id = auth.uid() or public.is_admin());

drop policy if exists "profile_follows_read_related" on public.profile_follows;
create policy "profile_follows_read_related" on public.profile_follows
for select using (
  public.is_admin()
  or follower_id = auth.uid()
  or followed_id = auth.uid()
  or (deleted_at is null and public.is_active_profile(follower_id) and public.is_active_profile(followed_id))
);

drop policy if exists "profile_follows_manage_own" on public.profile_follows;
create policy "profile_follows_manage_own" on public.profile_follows
for all using (follower_id = auth.uid() or public.is_admin())
with check (follower_id = auth.uid() or public.is_admin());

drop policy if exists "profile_connections_related" on public.profile_connections;
create policy "profile_connections_related" on public.profile_connections
for all using (auth.uid() in (requester_id, receiver_id) or public.is_admin())
with check (auth.uid() in (requester_id, receiver_id) or public.is_admin());

drop policy if exists "profile_hides_manage_own" on public.profile_hides;
create policy "profile_hides_manage_own" on public.profile_hides
for all using (viewer_id = auth.uid() or public.is_admin()) with check (viewer_id = auth.uid() or public.is_admin());

drop policy if exists "post_media_read_visible" on public.post_media;
create policy "post_media_read_visible" on public.post_media
for select using (
  public.is_admin()
  or exists (
    select 1 from public.posts p
    where p.id = post_id
      and p.status = 'approved'
      and p.deleted_at is null
      and public.is_active_profile(p.author_id)
      and not public.has_block_between(auth.uid(), p.author_id)
  )
);

drop policy if exists "post_media_manage_author" on public.post_media;
create policy "post_media_manage_author" on public.post_media
for all using (
  exists (select 1 from public.posts p where p.id = post_id and p.author_id = auth.uid())
) with check (
  exists (select 1 from public.posts p where p.id = post_id and p.author_id = auth.uid())
);

drop policy if exists "post_hides_manage_own" on public.post_hides;
create policy "post_hides_manage_own" on public.post_hides
for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "post_comment_reactions_manage_own" on public.post_comment_reactions;
create policy "post_comment_reactions_manage_own" on public.post_comment_reactions
for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "story_reactions_manage_own" on public.story_reactions;
create policy "story_reactions_manage_own" on public.story_reactions
for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "message_read_receipts_related" on public.message_read_receipts;
create policy "message_read_receipts_related" on public.message_read_receipts
for all using (
  user_id = auth.uid()
  or public.is_admin()
  or exists (
    select 1
    from public.messages m
    join public.conversation_members cm on cm.conversation_id = m.conversation_id
    where m.id = message_id and cm.user_id = auth.uid()
  )
) with check (user_id = auth.uid() or public.is_admin());

drop policy if exists "message_attachments_read_member" on public.message_attachments;
create policy "message_attachments_read_member" on public.message_attachments
for select using (
  public.is_admin()
  or exists (
    select 1
    from public.messages m
    join public.conversation_members cm on cm.conversation_id = m.conversation_id
    where m.id = message_id and cm.user_id = auth.uid()
  )
);

drop policy if exists "message_attachments_manage_sender" on public.message_attachments;
create policy "message_attachments_manage_sender" on public.message_attachments
for all using (
  exists (select 1 from public.messages m where m.id = message_id and m.sender_id = auth.uid())
) with check (
  exists (select 1 from public.messages m where m.id = message_id and m.sender_id = auth.uid())
);

drop policy if exists "service_offerings_read_visible" on public.service_offerings;
create policy "service_offerings_read_visible" on public.service_offerings
for select using (public.is_admin() or (status = 'approved' and deleted_at is null));

drop policy if exists "service_offerings_manage_provider_owner" on public.service_offerings;
create policy "service_offerings_manage_provider_owner" on public.service_offerings
for all using (
  exists (select 1 from public.service_providers sp where sp.id = provider_id and sp.owner_id = auth.uid())
) with check (
  exists (select 1 from public.service_providers sp where sp.id = provider_id and sp.owner_id = auth.uid())
);

drop policy if exists "service_listings_select_owner_or_admin" on public.service_listings;
create policy "service_listings_select_owner_or_admin" on public.service_listings
for select using (
  public.is_admin()
  or exists (select 1 from public.service_providers sp where sp.id = provider_id and sp.owner_id = auth.uid())
);

drop policy if exists "service_listings_manage_owner_or_admin" on public.service_listings;
create policy "service_listings_manage_owner_or_admin" on public.service_listings
for all using (
  public.is_admin()
  or exists (select 1 from public.service_providers sp where sp.id = provider_id and sp.owner_id = auth.uid())
) with check (
  public.is_admin()
  or exists (select 1 from public.service_providers sp where sp.id = provider_id and sp.owner_id = auth.uid())
);

drop policy if exists "answer_reactions_manage_own" on public.answer_reactions;
create policy "answer_reactions_manage_own" on public.answer_reactions
for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "moderation_status_events_admin_only" on public.moderation_status_events;
create policy "moderation_status_events_admin_only" on public.moderation_status_events
for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "payment_events_admin_only" on public.payment_events;
create policy "payment_events_admin_only" on public.payment_events
for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "onboarding_events_own_or_admin" on public.onboarding_events;
create policy "onboarding_events_own_or_admin" on public.onboarding_events
for all using (user_id = auth.uid() or public.is_admin()) with check (user_id = auth.uid() or public.is_admin());

drop policy if exists "storage_admin_read_reports_media" on storage.objects;
create policy "storage_admin_read_reports_media" on storage.objects
for select using (bucket_id = 'reports-media' and public.is_admin());


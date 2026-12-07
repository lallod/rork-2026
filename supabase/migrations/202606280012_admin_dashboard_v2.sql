-- Admin Dashboard v2 foundation.
-- Additive and safe: creates admin-managed master-data/config tables and
-- tightens story media to photo-only for production.

create table if not exists public.profile_option_groups (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  label text not null,
  description text,
  sort_order integer not null default 0,
  active boolean not null default true,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.profile_options (
  id uuid primary key default gen_random_uuid(),
  group_slug text not null references public.profile_option_groups(slug) on delete cascade,
  value text not null,
  label text not null,
  keywords text[] not null default '{}',
  sort_order integer not null default 0,
  active boolean not null default true,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (group_slug, value)
);

create table if not exists public.service_category_options (
  id uuid primary key default gen_random_uuid(),
  parent_slug text,
  slug text not null unique,
  label text not null,
  audience text not null default 'everyone',
  icon text,
  sort_order integer not null default 0,
  active boolean not null default true,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.event_categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  label text not null,
  sort_order integer not null default 0,
  active boolean not null default true,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.question_categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  label text not null,
  sort_order integer not null default 0,
  active boolean not null default true,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.report_categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  label text not null,
  severity text not null default 'medium',
  sort_order integer not null default 0,
  active boolean not null default true,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.safety_content_pages (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  body text not null default '',
  locale text not null default 'en',
  active boolean not null default true,
  sort_order integer not null default 0,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.membership_plans (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text,
  price_label text,
  features text[] not null default '{}',
  limits jsonb not null default '{}',
  active boolean not null default true,
  sort_order integer not null default 0,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.feature_flags (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  label text not null,
  description text,
  enabled boolean not null default false,
  audience text not null default 'all',
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.app_content_blocks (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  area text not null,
  title text not null,
  body text not null default '',
  image_key text,
  cta_label text,
  cta_target text,
  locale text not null default 'en',
  active boolean not null default true,
  sort_order integer not null default 0,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.content_moderation_queue (
  id uuid primary key default gen_random_uuid(),
  target_type text not null,
  target_id uuid not null,
  owner_id uuid references public.profiles(user_id) on delete set null,
  status public.moderation_status not null default 'pending',
  priority text not null default 'normal',
  reason text,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles(user_id) on delete set null,
  unique (target_type, target_id)
);

create table if not exists public.profile_photo_reviews (
  id uuid primary key default gen_random_uuid(),
  profile_photo_id uuid not null references public.profile_photos(id) on delete cascade,
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  status public.moderation_status not null default 'pending',
  reason text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles(user_id) on delete set null,
  unique (profile_photo_id)
);

create table if not exists public.admin_role_permissions (
  id uuid primary key default gen_random_uuid(),
  role_key text not null,
  permission_key text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (role_key, permission_key)
);

create table if not exists public.admin_sessions (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid references public.profiles(user_id) on delete set null,
  signed_in_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  user_agent text,
  metadata jsonb not null default '{}'
);

alter table public.profile_option_groups enable row level security;
alter table public.profile_options enable row level security;
alter table public.service_category_options enable row level security;
alter table public.event_categories enable row level security;
alter table public.question_categories enable row level security;
alter table public.report_categories enable row level security;
alter table public.safety_content_pages enable row level security;
alter table public.membership_plans enable row level security;
alter table public.feature_flags enable row level security;
alter table public.app_content_blocks enable row level security;
alter table public.content_moderation_queue enable row level security;
alter table public.profile_photo_reviews enable row level security;
alter table public.admin_role_permissions enable row level security;
alter table public.admin_sessions enable row level security;

drop policy if exists "admin_master_data_read_public_active" on public.profile_option_groups;
create policy "admin_master_data_read_public_active" on public.profile_option_groups
for select using (active or public.is_admin());

drop policy if exists "profile_options_read_public_active" on public.profile_options;
create policy "profile_options_read_public_active" on public.profile_options
for select using (active or public.is_admin());

drop policy if exists "service_category_options_read_public_active" on public.service_category_options;
create policy "service_category_options_read_public_active" on public.service_category_options
for select using (active or public.is_admin());

drop policy if exists "event_categories_read_public_active" on public.event_categories;
create policy "event_categories_read_public_active" on public.event_categories
for select using (active or public.is_admin());

drop policy if exists "question_categories_read_public_active" on public.question_categories;
create policy "question_categories_read_public_active" on public.question_categories
for select using (active or public.is_admin());

drop policy if exists "report_categories_read_auth_active" on public.report_categories;
create policy "report_categories_read_auth_active" on public.report_categories
for select using (auth.uid() is not null and (active or public.is_admin()));

drop policy if exists "safety_content_pages_read_public_active" on public.safety_content_pages;
create policy "safety_content_pages_read_public_active" on public.safety_content_pages
for select using (active or public.is_admin());

drop policy if exists "membership_plans_read_public_active" on public.membership_plans;
create policy "membership_plans_read_public_active" on public.membership_plans
for select using (active or public.is_admin());

drop policy if exists "app_content_blocks_read_public_active" on public.app_content_blocks;
create policy "app_content_blocks_read_public_active" on public.app_content_blocks
for select using (active or public.is_admin());

drop policy if exists "feature_flags_admin_only" on public.feature_flags;
create policy "feature_flags_admin_only" on public.feature_flags
for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "admin_role_permissions_admin_only" on public.admin_role_permissions;
create policy "admin_role_permissions_admin_only" on public.admin_role_permissions
for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "content_moderation_queue_admin_only" on public.content_moderation_queue;
create policy "content_moderation_queue_admin_only" on public.content_moderation_queue
for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "profile_photo_reviews_admin_only" on public.profile_photo_reviews;
create policy "profile_photo_reviews_admin_only" on public.profile_photo_reviews
for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "admin_sessions_admin_only" on public.admin_sessions;
create policy "admin_sessions_admin_only" on public.admin_sessions
for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "admin_master_data_write_admin" on public.profile_option_groups;
create policy "admin_master_data_write_admin" on public.profile_option_groups
for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "profile_options_write_admin" on public.profile_options;
create policy "profile_options_write_admin" on public.profile_options
for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "service_category_options_write_admin" on public.service_category_options;
create policy "service_category_options_write_admin" on public.service_category_options
for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "event_categories_write_admin" on public.event_categories;
create policy "event_categories_write_admin" on public.event_categories
for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "question_categories_write_admin" on public.question_categories;
create policy "question_categories_write_admin" on public.question_categories
for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "report_categories_write_admin" on public.report_categories;
create policy "report_categories_write_admin" on public.report_categories
for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "safety_content_pages_write_admin" on public.safety_content_pages;
create policy "safety_content_pages_write_admin" on public.safety_content_pages
for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "membership_plans_write_admin" on public.membership_plans;
create policy "membership_plans_write_admin" on public.membership_plans
for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "app_content_blocks_write_admin" on public.app_content_blocks;
create policy "app_content_blocks_write_admin" on public.app_content_blocks
for all using (public.is_admin()) with check (public.is_admin());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'story-media',
  'story-media',
  true,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'image/heic']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

insert into public.profile_option_groups (slug, label, sort_order)
values
  ('kurdish_region', 'Kurdish region / origin', 10),
  ('hometown', 'Kurdish hometowns', 20),
  ('tribe', 'Tribe / family identity', 30),
  ('occupation', 'Occupation', 40),
  ('education', 'Education', 50),
  ('dialect', 'Kurdish dialect', 60),
  ('interests', 'Interests', 70),
  ('dating_filters', 'Dating filters', 80)
on conflict (slug) do update set label = excluded.label, sort_order = excluded.sort_order;

insert into public.profile_options (group_slug, value, label, keywords, sort_order)
values
  ('kurdish_region', 'bakur', 'Bakur / North Kurdistan', array['north','turkey','amed','diyarbakir'], 10),
  ('kurdish_region', 'bashur', 'Bashur / South Kurdistan', array['south','iraq','hewler','erbil'], 20),
  ('kurdish_region', 'rojhalat', 'Rojhilat / East Kurdistan', array['east','iran','sine','mahabad'], 30),
  ('kurdish_region', 'rojava', 'Rojava / West Kurdistan', array['west','syria','qamishli','kobani'], 40),
  ('hometown', 'Amed / Diyarbakir', 'Amed / Diyarbakir', array['bakur','diyarbakir'], 10),
  ('hometown', 'Mardin', 'Mardin', array['bakur'], 20),
  ('hometown', 'Erbil / Hewler', 'Erbil / Hewler', array['bashur','hawler'], 30),
  ('hometown', 'Duhok', 'Duhok', array['bashur'], 40),
  ('hometown', 'Sulaymaniyah / Slemani', 'Sulaymaniyah / Slemani', array['bashur','silemani'], 50),
  ('hometown', 'Qamishli', 'Qamishli', array['rojava'], 60),
  ('hometown', 'Kobani', 'Kobani', array['rojava'], 70),
  ('hometown', 'Mahabad', 'Mahabad', array['rojhilat'], 80),
  ('hometown', 'Sanandaj / Sine', 'Sanandaj / Sine', array['rojhilat'], 90),
  ('tribe', 'Barzani', 'Barzani', '{}', 10),
  ('tribe', 'Jaff', 'Jaff', '{}', 20),
  ('tribe', 'Harki', 'Harki', '{}', 30),
  ('tribe', 'Feyli', 'Feyli', '{}', 40),
  ('tribe', 'Prefer not to say', 'Prefer not to say', '{}', 90),
  ('occupation', 'Student', 'Student', '{}', 10),
  ('occupation', 'Software / Tech', 'Software / Tech', '{}', 20),
  ('occupation', 'Designer / Creative', 'Designer / Creative', '{}', 30),
  ('occupation', 'Healthcare', 'Healthcare', '{}', 40),
  ('occupation', 'Business owner', 'Business owner', '{}', 50),
  ('education', 'High school', 'High school', '{}', 10),
  ('education', 'University student', 'University student', '{}', 20),
  ('education', 'Bachelor''s degree', 'Bachelor''s degree', '{}', 30),
  ('education', 'Master''s degree', 'Master''s degree', '{}', 40),
  ('dialect', 'Kurmanji', 'Kurmanji', '{}', 10),
  ('dialect', 'Sorani', 'Sorani', '{}', 20),
  ('dialect', 'Zazaki / Kirmancki', 'Zazaki / Kirmancki', '{}', 30),
  ('dialect', 'Gorani / Hawrami', 'Gorani / Hawrami', '{}', 40),
  ('interests', 'Marriage-minded', 'Marriage-minded', '{}', 10),
  ('interests', 'Kurdish music', 'Kurdish music', '{}', 20),
  ('interests', 'Govend / dance', 'Govend / dance', '{}', 30),
  ('interests', 'Kurdish food', 'Kurdish food', '{}', 40),
  ('interests', 'Travel', 'Travel', '{}', 50),
  ('interests', 'Family-oriented', 'Family-oriented', '{}', 60),
  ('dating_filters', 'verified_only', 'Verified only', '{}', 10),
  ('dating_filters', 'online_only', 'Online only', '{}', 20),
  ('dating_filters', 'with_photos_only', 'With photos only', '{}', 30),
  ('dating_filters', 'men', 'Men', '{}', 40),
  ('dating_filters', 'women', 'Women', '{}', 50)
on conflict (group_slug, value) do update set
  label = excluded.label,
  keywords = excluded.keywords,
  sort_order = excluded.sort_order;

insert into public.service_category_options (slug, label, audience, icon, sort_order)
select slug, name, coalesce(audience, 'everyone'), icon, coalesce(sort_order, 0)
from public.service_categories
on conflict (slug) do update set
  label = excluded.label,
  audience = excluded.audience,
  icon = excluded.icon,
  sort_order = excluded.sort_order;

insert into public.report_categories (slug, label, severity, sort_order)
values
  ('fake_profile', 'Fake profile or impersonation', 'high', 10),
  ('harassment', 'Harassment or hate', 'high', 20),
  ('sexual_content', 'Sexual content', 'critical', 30),
  ('scam', 'Scam or money request', 'critical', 40),
  ('underage', 'Underage user', 'critical', 50),
  ('spam', 'Spam', 'medium', 60),
  ('other', 'Other safety concern', 'medium', 70)
on conflict (slug) do update set label = excluded.label, severity = excluded.severity, sort_order = excluded.sort_order;

insert into public.event_categories (slug, label, sort_order)
values
  ('concerts', 'Kurdish concerts', 10),
  ('dance', 'Dance and Govend', 20),
  ('culture', 'Cultural nights', 30),
  ('newroz', 'Newroz', 40),
  ('community', 'Community events', 50)
on conflict (slug) do update set label = excluded.label, sort_order = excluded.sort_order;

insert into public.question_categories (slug, label, sort_order)
values
  ('dating', 'Dating', 10),
  ('culture', 'Kurdish culture', 20),
  ('services', 'Services', 30),
  ('events', 'Events', 40),
  ('safety', 'Safety', 50)
on conflict (slug) do update set label = excluded.label, sort_order = excluded.sort_order;

insert into public.membership_plans (slug, name, description, price_label, features, limits, sort_order)
values
  ('free', 'Free', 'Core community, dating, services, and events access.', 'Free', array['Create profile', 'Browse feed', 'Basic dating filters'], '{"daily_likes":10,"superlikes":0}'::jsonb, 10),
  ('premium-preview', 'Premium Preview', 'Preview-only plan until production payments are configured.', 'Preview', array['More visibility', 'Advanced filters', 'Priority profile'], '{"daily_likes":50,"superlikes":3}'::jsonb, 20)
on conflict (slug) do update set
  name = excluded.name,
  description = excluded.description,
  price_label = excluded.price_label,
  features = excluded.features,
  limits = excluded.limits,
  sort_order = excluded.sort_order;

insert into public.feature_flags (key, label, description, enabled, audience)
values
  ('payments_enabled', 'Payments enabled', 'Production payment mutations are disabled until provider credentials are configured.', false, 'admin'),
  ('push_delivery_enabled', 'Push delivery enabled', 'Production push sending is disabled until native push token flow is complete.', false, 'admin'),
  ('story_video_uploads', 'Story video uploads', 'Product decision: stories are photo-only for launch.', false, 'admin'),
  ('admin_role_management', 'Admin role management', 'Super admin only.', false, 'super_admin')
on conflict (key) do update set
  label = excluded.label,
  description = excluded.description,
  enabled = excluded.enabled,
  audience = excluded.audience;

insert into public.safety_content_pages (slug, title, body, sort_order)
values
  ('dating-safety', 'Dating safety', 'Meet carefully, report suspicious behavior, and use block/report when needed.', 10),
  ('photo-verification', 'Photo verification', 'Profile photos should clearly represent the account owner and follow community standards.', 20),
  ('reporting', 'Reporting', 'Reports are reviewed by admins and can lead to hiding, suspension, or account deletion.', 30)
on conflict (slug) do update set title = excluded.title, body = excluded.body, sort_order = excluded.sort_order;

insert into public.app_content_blocks (slug, area, title, body, sort_order)
values
  ('welcome-dating', 'welcome', 'Dating', 'Match with Kurdish identity, values, photos, and intent.', 10),
  ('welcome-services', 'welcome', 'Services', 'Find Kurdish products, providers, reviews, and contact options.', 20),
  ('welcome-events', 'welcome', 'Events', 'Discover Kurdish concerts, dancing, cultural nights, and RSVP.', 30),
  ('welcome-safety', 'welcome', 'Safety', 'Use block, report, privacy controls, and admin review.', 40)
on conflict (slug) do update set
  area = excluded.area,
  title = excluded.title,
  body = excluded.body,
  sort_order = excluded.sort_order;

create index if not exists profile_options_group_sort_idx on public.profile_options(group_slug, sort_order);
create index if not exists content_moderation_queue_status_idx on public.content_moderation_queue(status, priority, created_at desc);
create index if not exists profile_photo_reviews_status_idx on public.profile_photo_reviews(status, created_at desc);
create index if not exists app_content_blocks_area_idx on public.app_content_blocks(area, locale, sort_order);

-- Keep project-owned QA accounts usable for internal testing without presenting
-- them as human launch users or public dating inventory.

alter table public.profiles
  add column if not exists is_internal_test_account boolean not null default false;

comment on column public.profiles.is_internal_test_account
is 'True only for project-controlled QA accounts. These accounts never count as consenting human launch users.';

update public.profiles
set is_internal_test_account = true,
    profile_visibility = 'none',
    updated_at = now()
where lower(email) in (
  'kurdish.designer+qa01@gmail.com',
  'kurdish.designer+qa02@gmail.com',
  'kurdish.designer+qa03@gmail.com',
  'kurdish.designer+qa04@gmail.com',
  'kurdish.designer+qa05@gmail.com',
  'kurdish.designer+qa06@gmail.com',
  'kurdish.designer+qa07@gmail.com',
  'kurdish.designer+qa08@gmail.com',
  'kurdish.designer+qa09@gmail.com',
  'kurdish.designer+qa10@gmail.com'
);

update public.user_settings settings
set profile_visibility = 'none',
    updated_at = now()
from public.profiles profile
where settings.user_id = profile.user_id
  and profile.is_internal_test_account = true;

create index if not exists profiles_internal_test_account_idx
  on public.profiles(is_internal_test_account, status, created_at desc)
  where deleted_at is null;

create or replace function public.is_real_active_profile(profile_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles profile
    where profile.user_id = profile_user_id
      and profile.deleted_at is null
      and profile.status = 'active'
      and profile.profile_completed_at is not null
      and coalesce(profile.completion_score, 0) >= 70
      and coalesce(profile.is_synthetic_user, false) = false
      and coalesce(profile.is_internal_test_account, false) = false
  )
$$;

create or replace function public.admin_real_tester_launch_requirements()
returns table (
  requirement_key text,
  label text,
  current_count bigint,
  target_count bigint,
  next_action text,
  action_section text,
  requires_physical_device boolean,
  sort_order integer
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.role() <> 'service_role' and not public.is_admin() then
    raise exception 'Admin access required' using errcode = '42501';
  end if;

  return query
  with launch_members as (
    select profile.user_id
    from public.profiles profile
    where profile.role = 'member'
      and profile.status = 'active'
      and profile.deleted_at is null
      and coalesce(profile.is_synthetic_user, false) = false
      and coalesce(profile.is_internal_test_account, false) = false
      and profile.profile_completed_at is not null
      and coalesce(profile.completion_score, 0) >= 70
      and public.has_current_legal_consents(profile.user_id)
  ),
  counts as (
    select 'real_active_profiles'::text as key, count(*)::bigint as value
    from public.profiles profile
    where profile.role = 'member' and profile.status = 'active' and profile.deleted_at is null
      and coalesce(profile.is_synthetic_user, false) = false
      and coalesce(profile.is_internal_test_account, false) = false
      and profile.profile_completed_at is not null and coalesce(profile.completion_score, 0) >= 70
    union all
    select 'real_profiles_with_current_legal_consents', count(*)::bigint
    from public.profiles profile
    where profile.role = 'member' and profile.status = 'active' and profile.deleted_at is null
      and coalesce(profile.is_synthetic_user, false) = false
      and coalesce(profile.is_internal_test_account, false) = false
      and public.has_current_legal_consents(profile.user_id)
    union all
    select 'real_profile_photos_approved', count(distinct profile.user_id)::bigint
    from public.profile_photos photo
    join public.profiles profile on profile.user_id = photo.user_id
    where profile.role = 'member' and profile.status = 'active' and profile.deleted_at is null
      and coalesce(profile.is_synthetic_user, false) = false
      and coalesce(profile.is_internal_test_account, false) = false
      and profile.profile_completed_at is not null and coalesce(profile.completion_score, 0) >= 70
      and photo.status = 'approved' and photo.deleted_at is null
    union all
    select 'human_verified_beta_sessions', count(*)::bigint
    from public.beta_invites invite
    join launch_members member on member.user_id = invite.accepted_by
    join public.profiles verifier on verifier.user_id::text = nullif(invite.metadata ->> 'human_session_verified_by', '')
    where invite.status = 'accepted'
      and invite.metadata ->> 'human_session_status' = 'passed'
      and nullif(invite.metadata ->> 'human_session_verified_at', '') is not null
      and length(btrim(coalesce(invite.metadata ->> 'human_session_device', ''))) >= 2
      and length(btrim(coalesce(invite.metadata ->> 'human_session_build', ''))) >= 2
      and length(btrim(coalesce(invite.metadata ->> 'human_session_evidence', ''))) >= 20
      and verifier.role in ('admin', 'super_admin')
      and verifier.status = 'active' and verifier.deleted_at is null
      and coalesce(verifier.is_synthetic_user, false) = false
      and coalesce(verifier.is_internal_test_account, false) = false
    union all
    select 'pending_message_requests', count(*)::bigint
    from public.message_requests request
    where request.status = 'pending'
      and request.sender_id in (select user_id from launch_members)
      and request.receiver_id in (select user_id from launch_members)
    union all
    select 'approved_posts', count(*)::bigint
    from public.posts post
    where post.status = 'approved' and post.deleted_at is null
      and post.author_id in (select user_id from launch_members)
    union all
    select 'active_stories', count(*)::bigint
    from public.stories story
    where story.status = 'approved' and story.deleted_at is null and story.expires_at > now()
      and story.author_id in (select user_id from launch_members)
    union all
    select 'live_service_listings', count(*)::bigint
    from public.service_listings listing
    join public.service_providers provider on provider.id = listing.provider_id
    where listing.status = 'active' and provider.status = 'approved' and provider.deleted_at is null
      and provider.owner_id in (select user_id from launch_members)
    union all
    select 'service_contacts', count(*)::bigint
    from public.service_contacts contact
    join public.services service on service.id = contact.service_id
    join public.service_providers provider on provider.id = service.provider_id
    where contact.requester_id in (select user_id from launch_members)
      and service.status = 'approved' and service.deleted_at is null
      and provider.status = 'approved' and provider.deleted_at is null
      and provider.owner_id in (select user_id from launch_members)
    union all
    select 'approved_service_reviews', count(*)::bigint
    from public.service_reviews review
    join public.services service on service.id = review.service_id
    join public.service_providers provider on provider.id = service.provider_id
    where review.status = 'approved' and review.deleted_at is null
      and review.reviewer_id in (select user_id from launch_members)
      and service.status = 'approved' and service.deleted_at is null
      and provider.status = 'approved' and provider.deleted_at is null
      and provider.owner_id in (select user_id from launch_members)
    union all
    select 'enabled_push_devices', count(*)::bigint
    from public.push_devices device
    where device.disabled_at is null and device.user_id in (select user_id from launch_members)
  ),
  definitions(requirement_key, label, target_count, next_action, action_section, requires_physical_device, sort_order) as (
    values
      ('real_active_profiles', 'Launch-ready real profiles', 10::bigint, 'Have more consenting adults register and complete onboarding to at least 70%.', 'users', false, 10),
      ('real_profiles_with_current_legal_consents', 'Current legal consents', 10::bigint, 'Each tester must personally accept the current policies in the app.', 'users', false, 20),
      ('real_profile_photos_approved', 'Approved real profile photos', 10::bigint, 'Review and approve one rights-cleared photo for every real tester.', 'photo-verification', false, 30),
      ('human_verified_beta_sessions', 'Documented human test sessions', 10::bigint, 'Record device, build and specific test evidence after each person completes a session.', 'beta-invites', true, 40),
      ('pending_message_requests', 'Pending message request', 1::bigint, 'One tester sends a request to an eligible tester and leaves it pending for verification.', 'users', false, 50),
      ('approved_posts', 'Approved real posts', 5::bigint, 'One tester publishes one additional genuine post; admin reviews it.', 'posts', false, 60),
      ('active_stories', 'Active story', 1::bigint, 'One tester publishes a story; admin reviews it before it expires.', 'stories', false, 70),
      ('live_service_listings', 'Active service listing', 1::bigint, 'A real provider submits a service; admin approves and activates the listing.', 'services', false, 80),
      ('service_contacts', 'Service contact', 1::bigint, 'A second tester contacts the active provider through the service screen.', 'services', false, 90),
      ('approved_service_reviews', 'Approved service review', 1::bigint, 'After the contact flow, the customer submits a genuine review for admin approval.', 'services', false, 100),
      ('enabled_push_devices', 'Physical push device', 1::bigint, 'Install a native build on a real phone, sign in and allow notifications.', 'push-health', true, 110)
  )
  select definition.requirement_key, definition.label, coalesce(counts.value, 0), definition.target_count,
    definition.next_action, definition.action_section, definition.requires_physical_device, definition.sort_order
  from definitions definition
  left join counts on counts.key = definition.requirement_key
  order by definition.sort_order;
end;
$$;

revoke all on function public.admin_real_tester_launch_requirements() from public, anon;
grant execute on function public.admin_real_tester_launch_requirements() to authenticated, service_role;

create or replace function public.guard_human_beta_test_account()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.accepted_by is not null
    and (
      coalesce(new.metadata ->> 'enrollment_source', '') = 'admin_public_beta'
      or coalesce(new.metadata ->> 'human_session_status', '') = 'passed'
    )
    and exists (
      select 1
      from public.profiles profile
      where profile.user_id = new.accepted_by
        and coalesce(profile.is_internal_test_account, false) = true
    ) then
    raise exception 'Internal QA accounts cannot count as human beta testers' using errcode = '22023';
  end if;
  return new;
end;
$$;

drop trigger if exists beta_invites_human_test_account_guard on public.beta_invites;
create trigger beta_invites_human_test_account_guard
before insert or update of accepted_by, metadata on public.beta_invites
for each row execute function public.guard_human_beta_test_account();

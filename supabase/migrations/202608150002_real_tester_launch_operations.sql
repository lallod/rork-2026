-- Give admins an auditable, invite-code-free workflow for the final real-user beta.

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
    select p.user_id
    from public.profiles p
    where p.role = 'member'
      and p.status = 'active'
      and p.deleted_at is null
      and coalesce(p.is_synthetic_user, false) = false
      and p.profile_completed_at is not null
      and coalesce(p.completion_score, 0) >= 70
      and public.has_current_legal_consents(p.user_id)
  ),
  counts as (
    select 'real_active_profiles'::text as key, count(*)::bigint as value
    from public.profiles p
    where p.role = 'member' and p.status = 'active' and p.deleted_at is null
      and coalesce(p.is_synthetic_user, false) = false
      and p.profile_completed_at is not null and coalesce(p.completion_score, 0) >= 70
    union all
    select 'real_profiles_with_current_legal_consents', count(*)::bigint
    from public.profiles p
    where p.role = 'member' and p.status = 'active' and p.deleted_at is null
      and coalesce(p.is_synthetic_user, false) = false
      and public.has_current_legal_consents(p.user_id)
    union all
    select 'real_profile_photos_approved', count(distinct p.user_id)::bigint
    from public.profile_photos pp
    join public.profiles p on p.user_id = pp.user_id
    where p.role = 'member' and p.status = 'active' and p.deleted_at is null
      and coalesce(p.is_synthetic_user, false) = false
      and p.profile_completed_at is not null and coalesce(p.completion_score, 0) >= 70
      and pp.status = 'approved' and pp.deleted_at is null
    union all
    select 'human_verified_beta_sessions', count(*)::bigint
    from public.beta_invites bi
    join launch_members lm on lm.user_id = bi.accepted_by
    join public.profiles verifier on verifier.user_id::text = nullif(bi.metadata ->> 'human_session_verified_by', '')
    where bi.status = 'accepted'
      and bi.metadata ->> 'human_session_status' = 'passed'
      and nullif(bi.metadata ->> 'human_session_verified_at', '') is not null
      and length(btrim(coalesce(bi.metadata ->> 'human_session_device', ''))) >= 2
      and length(btrim(coalesce(bi.metadata ->> 'human_session_build', ''))) >= 2
      and length(btrim(coalesce(bi.metadata ->> 'human_session_evidence', ''))) >= 20
      and verifier.role in ('admin', 'super_admin')
      and verifier.status = 'active' and verifier.deleted_at is null
      and coalesce(verifier.is_synthetic_user, false) = false
    union all
    select 'pending_message_requests', count(*)::bigint
    from public.message_requests mr
    where mr.status = 'pending'
      and mr.sender_id in (select user_id from launch_members)
      and mr.receiver_id in (select user_id from launch_members)
    union all
    select 'approved_posts', count(*)::bigint
    from public.posts p
    where p.status = 'approved' and p.deleted_at is null
      and p.author_id in (select user_id from launch_members)
    union all
    select 'active_stories', count(*)::bigint
    from public.stories s
    where s.status = 'approved' and s.deleted_at is null and s.expires_at > now()
      and s.author_id in (select user_id from launch_members)
    union all
    select 'live_service_listings', count(*)::bigint
    from public.service_listings sl
    join public.service_providers sp on sp.id = sl.provider_id
    where sl.status = 'active' and sp.status = 'approved' and sp.deleted_at is null
      and sp.owner_id in (select user_id from launch_members)
    union all
    select 'service_contacts', count(*)::bigint
    from public.service_contacts sc
    join public.services s on s.id = sc.service_id
    join public.service_providers sp on sp.id = s.provider_id
    where sc.requester_id in (select user_id from launch_members)
      and s.status = 'approved' and s.deleted_at is null
      and sp.status = 'approved' and sp.deleted_at is null
      and sp.owner_id in (select user_id from launch_members)
    union all
    select 'approved_service_reviews', count(*)::bigint
    from public.service_reviews sr
    join public.services s on s.id = sr.service_id
    join public.service_providers sp on sp.id = s.provider_id
    where sr.status = 'approved' and sr.deleted_at is null
      and sr.reviewer_id in (select user_id from launch_members)
      and s.status = 'approved' and s.deleted_at is null
      and sp.status = 'approved' and sp.deleted_at is null
      and sp.owner_id in (select user_id from launch_members)
    union all
    select 'enabled_push_devices', count(*)::bigint
    from public.push_devices pd
    where pd.disabled_at is null and pd.user_id in (select user_id from launch_members)
  ),
  definitions(requirement_key, label, target_count, next_action, action_section, requires_physical_device, sort_order) as (
    values
      ('real_active_profiles', 'Launch-ready real profiles', 10::bigint, 'Have seven more adults complete onboarding to at least 70%.', 'users', false, 10),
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
  select d.requirement_key, d.label, coalesce(c.value, 0), d.target_count,
    d.next_action, d.action_section, d.requires_physical_device, d.sort_order
  from definitions d
  left join counts c on c.key = d.requirement_key
  order by d.sort_order;
end;
$$;

revoke all on function public.admin_real_tester_launch_requirements() from public, anon;
grant execute on function public.admin_real_tester_launch_requirements() to authenticated, service_role;

comment on function public.admin_real_tester_launch_requirements()
is 'Returns the exact real-user launch requirements used by the final beta operator panel.';

create or replace function public.admin_enroll_real_beta_tester(
  target_user_id uuid,
  assignment_code text,
  paired_with_label text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  actor_id uuid := auth.uid();
  member public.profiles%rowtype;
  existing_invite public.beta_invites%rowtype;
  normalized_assignment text := lower(btrim(coalesce(assignment_code, '')));
  assignment_label text;
  assignment_actions text;
  resulting_id uuid;
begin
  if actor_id is null or not public.is_admin() then
    raise exception 'Admin access required' using errcode = '42501';
  end if;

  select * into member from public.profiles where user_id = target_user_id for update;
  if not found or member.role <> 'member' or member.deleted_at is not null
    or coalesce(member.is_synthetic_user, false) = true then
    raise exception 'Only a real, available member can join the human tester round' using errcode = '22023';
  end if;
  if nullif(btrim(coalesce(member.email, '')), '') is null then
    raise exception 'Tester profile needs an email address' using errcode = '22023';
  end if;

  select * into existing_invite
  from public.beta_invites
  where accepted_by = target_user_id or lower(email) = lower(member.email)
  order by case when accepted_by = target_user_id then 0 else 1 end, created_at desc
  limit 1
  for update;

  select x.label, x.actions into assignment_label, assignment_actions
  from (values
    ('dating-a', 'Dating flow A', 'Complete onboarding, swipe, create a mutual match, chat, and document the session.'),
    ('dating-b', 'Dating flow B', 'Complete onboarding, send one message request, receive/respond to dating activity, and document the session.'),
    ('community-post', 'Community author', 'Complete onboarding, publish one real post and one story, then document the session.'),
    ('community-response', 'Community responder', 'Complete onboarding, react and comment on real content, then document the session.'),
    ('service-provider', 'Service provider', 'Complete onboarding, submit a provider profile and service listing, then document the session.'),
    ('service-customer', 'Service customer', 'Complete onboarding, contact the test provider through the service screen, then document the session.'),
    ('service-review', 'Service reviewer', 'Complete onboarding, finish the service contact flow and submit a genuine review.'),
    ('safety', 'Safety and moderation', 'Complete onboarding, test block/report controls and document the session without fabricated reports.'),
    ('native-push', 'Native push', 'Complete onboarding on a physical phone, allow push, verify routing, and document the build.'),
    ('full-regression', 'Full regression', 'Complete onboarding and repeat the primary registration, profile, feed, service and account-safety flows.')
  ) as x(code, label, actions)
  where x.code = normalized_assignment;

  if assignment_label is null then
    raise exception 'Unsupported tester assignment' using errcode = '22023';
  end if;

  if existing_invite.id is null then
    insert into public.beta_invites (
      email, invite_code, status, invited_by, accepted_by, invited_at, accepted_at,
      expires_at, note, metadata
    ) values (
      lower(member.email),
      'KL-REAL-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
      'accepted', actor_id, target_user_id, now(), now(), null, assignment_label,
      jsonb_build_object(
        'required_actions', assignment_actions,
        'paired_with', btrim(coalesce(paired_with_label, '')),
        'enrollment_source', 'admin_public_beta',
        'human_session_status', 'not_started'
      )
    ) returning id into resulting_id;
  else
    update public.beta_invites
    set status = 'accepted', accepted_by = target_user_id, invited_by = actor_id,
      accepted_at = coalesce(accepted_at, now()), expires_at = null, note = assignment_label,
      metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
        'required_actions', assignment_actions,
        'paired_with', btrim(coalesce(paired_with_label, '')),
        'enrollment_source', 'admin_public_beta'
      )
    where id = existing_invite.id
    returning id into resulting_id;
  end if;

  insert into public.admin_actions (admin_id, action, target_type, target_id, metadata)
  values (actor_id, 'real_beta_tester_enrolled', 'profile', target_user_id,
    jsonb_build_object('beta_invite_id', resulting_id, 'assignment_code', normalized_assignment));

  return jsonb_build_object('invite_id', resulting_id, 'user_id', target_user_id, 'assignment', assignment_label);
end;
$$;

revoke all on function public.admin_enroll_real_beta_tester(uuid, text, text) from public, anon;
grant execute on function public.admin_enroll_real_beta_tester(uuid, text, text) to authenticated, service_role;

comment on function public.admin_enroll_real_beta_tester(uuid, text, text)
is 'Links an already registered real member to the public beta test round without requiring an invite code; all actions are audited.';

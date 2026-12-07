-- Preserve real beta launch assignment details in admin launch status.

drop function if exists public.beta_launch_status();

create function public.beta_launch_status()
returns table (
  id uuid,
  email text,
  invite_code text,
  status text,
  note text,
  required_actions text,
  paired_with text,
  invited_at timestamptz,
  accepted_at timestamptz,
  expires_at timestamptz,
  accepted_by uuid,
  user_id uuid,
  display_name text,
  profile_status text,
  completion_score integer,
  profile_completed_at timestamptz,
  profile_ready boolean,
  approved_photos bigint,
  dating_actions bigint,
  active_matches bigint,
  conversations bigint,
  messages_sent bigint,
  pending_message_requests bigint,
  approved_posts bigint,
  approved_comments bigint,
  post_reactions bigint,
  active_stories bigint,
  approved_questions bigint,
  approved_answers bigint,
  upcoming_events bigint,
  event_rsvps bigint,
  approved_service_providers bigint,
  approved_services bigint,
  live_service_listings bigint,
  service_contacts bigint,
  approved_service_reviews bigint,
  notifications bigint,
  enabled_push_devices bigint,
  next_action text
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.role() <> 'service_role' and not public.is_admin() then
    raise exception 'Admin access required';
  end if;

  return query
  with invite_rows as (
    select
      bi.id,
      bi.email,
      bi.invite_code,
      bi.status,
      bi.note,
      nullif(bi.metadata ->> 'required_actions', '') as required_actions,
      nullif(bi.metadata ->> 'paired_with', '') as paired_with,
      bi.invited_at,
      bi.accepted_at,
      bi.expires_at,
      bi.accepted_by,
      p.user_id,
      p.display_name,
      p.status::text as profile_status,
      coalesce(p.completion_score, 0)::integer as completion_score,
      p.profile_completed_at,
      (
        p.status = 'active'
        and p.deleted_at is null
        and coalesce(p.is_synthetic_user, false) = false
        and p.profile_completed_at is not null
        and coalesce(p.completion_score, 0) >= 70
      ) as profile_ready,
      coalesce((select count(*) from public.profile_photos pp where pp.user_id = p.user_id and pp.status = 'approved' and pp.deleted_at is null), 0) as approved_photos,
      coalesce((select count(*) from public.dating_actions da where da.actor_id = p.user_id or da.target_id = p.user_id), 0) as dating_actions,
      coalesce((select count(*) from public.matches m where m.unmatched_at is null and (m.user_a_id = p.user_id or m.user_b_id = p.user_id)), 0) as active_matches,
      coalesce((select count(distinct cm.conversation_id) from public.conversation_members cm join public.conversations c on c.id = cm.conversation_id where cm.user_id = p.user_id and c.deleted_at is null), 0) as conversations,
      coalesce((select count(*) from public.messages msg where msg.sender_id = p.user_id and msg.deleted_at is null), 0) as messages_sent,
      coalesce((select count(*) from public.message_requests mr where mr.status = 'pending' and (mr.sender_id = p.user_id or mr.receiver_id = p.user_id)), 0) as pending_message_requests,
      coalesce((select count(*) from public.posts po where po.author_id = p.user_id and po.status = 'approved' and po.deleted_at is null), 0) as approved_posts,
      coalesce((select count(*) from public.post_comments pc where pc.author_id = p.user_id and pc.status = 'approved' and pc.deleted_at is null), 0) as approved_comments,
      coalesce((select count(*) from public.post_reactions pr where pr.user_id = p.user_id), 0) as post_reactions,
      coalesce((select count(*) from public.stories st where st.author_id = p.user_id and st.status = 'approved' and st.deleted_at is null and st.expires_at > now()), 0) as active_stories,
      coalesce((select count(*) from public.questions q where q.author_id = p.user_id and q.status = 'approved' and q.deleted_at is null), 0) as approved_questions,
      coalesce((select count(*) from public.answers a where a.author_id = p.user_id and a.status = 'approved' and a.deleted_at is null), 0) as approved_answers,
      coalesce((select count(*) from public.events ev where ev.organizer_id = p.user_id and ev.status = 'approved' and ev.deleted_at is null and ev.starts_at > now()), 0) as upcoming_events,
      coalesce((select count(*) from public.event_rsvps er where er.user_id = p.user_id), 0) as event_rsvps,
      coalesce((select count(*) from public.service_providers sp where sp.owner_id = p.user_id and sp.status = 'approved' and sp.deleted_at is null), 0) as approved_service_providers,
      coalesce((select count(*) from public.services svc join public.service_providers sp on sp.id = svc.provider_id where sp.owner_id = p.user_id and svc.status = 'approved' and svc.deleted_at is null), 0) as approved_services,
      coalesce((select count(*) from public.service_listings sl join public.service_providers sp on sp.id = sl.provider_id where sp.owner_id = p.user_id and sl.status = 'active'), 0) as live_service_listings,
      coalesce((select count(*) from public.service_contacts sc where sc.requester_id = p.user_id or exists (select 1 from public.services svc join public.service_providers sp on sp.id = svc.provider_id where svc.id = sc.service_id and sp.owner_id = p.user_id)), 0) as service_contacts,
      coalesce((select count(*) from public.service_reviews sr where sr.reviewer_id = p.user_id and sr.status = 'approved' and sr.deleted_at is null), 0) as approved_service_reviews,
      coalesce((select count(*) from public.notifications n where n.user_id = p.user_id and n.deleted_at is null), 0) as notifications,
      coalesce((select count(*) from public.push_devices pd where pd.user_id = p.user_id and pd.disabled_at is null), 0) as enabled_push_devices
    from public.beta_invites bi
    left join public.profiles p on p.user_id = bi.accepted_by or lower(p.email) = lower(bi.email)
    where bi.status in ('pending', 'accepted')
  )
  select
    ir.*,
    case
      when ir.status <> 'accepted' and ir.user_id is null then 'Send invite code and wait for signup'
      when ir.user_id is null then 'Account not linked to invite yet'
      when not ir.profile_ready then 'Complete onboarding and make profile launch-ready'
      when ir.approved_photos < 1 then 'Upload and approve at least one real profile photo'
      when lower(coalesce(ir.note, '')) like '%dating%' and ir.dating_actions < 1 then 'Perform assigned dating swipe/like/pass'
      when lower(coalesce(ir.note, '')) like '%dating%' and ir.messages_sent < 1 then 'Complete assigned match/message flow'
      when lower(coalesce(ir.note, '')) like '%community%' and (ir.approved_posts + ir.approved_comments + ir.post_reactions + ir.active_stories) < 1 then 'Create assigned community content'
      when lower(coalesce(ir.note, '')) like '%q&a%' and (ir.approved_questions + ir.approved_answers) < 1 then 'Complete assigned Q&A action'
      when lower(coalesce(ir.note, '')) like '%event%' and (ir.upcoming_events + ir.event_rsvps) < 1 then 'Complete assigned event/RSVP action'
      when lower(coalesce(ir.note, '')) like '%service%' and (ir.approved_service_providers + ir.service_contacts + ir.approved_service_reviews) < 1 then 'Complete assigned service action'
      when lower(coalesce(ir.note, '')) like '%native%' and ir.enabled_push_devices < 1 then 'Log in on a real device and enable push'
      else 'Assigned tester baseline complete; check global readiness gaps'
    end as next_action
  from invite_rows ir
  order by ir.note nulls last, ir.invited_at asc, ir.email asc;
end;
$$;

grant execute on function public.beta_launch_status() to authenticated, service_role;

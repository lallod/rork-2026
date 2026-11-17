-- Let shared moderation/report guards recognize profile-photo, selfie-verification, and service-listing review targets.

create or replace function public.is_visible_moderation_target(report_target_type text, report_target_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when report_target_id is null then false
    when report_target_type in ('profile', 'person', 'user') then exists (
      select 1
      from public.profiles p
      where p.user_id = report_target_id
        and p.deleted_at is null
        and p.status = 'active'
        and coalesce(p.is_synthetic_user, false) = false
    )
    when report_target_type = 'profile_photo' then exists (
      select 1
      from public.profile_photos pp
      where pp.id = report_target_id
        and pp.deleted_at is null
        and public.is_real_active_profile(pp.user_id)
    )
    when report_target_type = 'profile_verification' then exists (
      select 1
      from public.profile_verifications pv
      where pv.id = report_target_id
        and pv.deleted_at is null
        and public.is_real_active_profile(pv.user_id)
    )
    when report_target_type = 'post' then exists (
      select 1
      from public.posts p
      where p.id = report_target_id
        and p.deleted_at is null
        and p.status = 'approved'
        and public.is_real_active_profile(p.author_id)
    )
    when report_target_type in ('post_comment', 'comment') then exists (
      select 1
      from public.post_comments pc
      join public.posts p on p.id = pc.post_id
      where pc.id = report_target_id
        and pc.deleted_at is null
        and pc.status = 'approved'
        and p.deleted_at is null
        and p.status = 'approved'
        and public.is_real_active_profile(pc.author_id)
        and public.is_real_active_profile(p.author_id)
    )
    when report_target_type = 'story' then exists (
      select 1
      from public.stories s
      where s.id = report_target_id
        and s.deleted_at is null
        and s.status = 'approved'
        and public.is_real_active_profile(s.author_id)
    )
    when report_target_type = 'question' then exists (
      select 1
      from public.questions q
      where q.id = report_target_id
        and q.deleted_at is null
        and q.status = 'approved'
        and public.is_real_active_profile(q.author_id)
    )
    when report_target_type = 'answer' then exists (
      select 1
      from public.answers a
      join public.questions q on q.id = a.question_id
      where a.id = report_target_id
        and a.deleted_at is null
        and a.status = 'approved'
        and q.deleted_at is null
        and q.status = 'approved'
        and public.is_real_active_profile(a.author_id)
        and public.is_real_active_profile(q.author_id)
    )
    when report_target_type = 'event' then exists (
      select 1
      from public.events e
      where e.id = report_target_id
        and e.deleted_at is null
        and e.status = 'approved'
        and public.is_real_active_profile(e.organizer_id)
    )
    when report_target_type = 'service' then (
      exists (
        select 1
        from public.service_providers sp
        where sp.id = report_target_id
          and sp.deleted_at is null
          and sp.status = 'approved'
          and public.is_real_active_profile(sp.owner_id)
      )
      or exists (
        select 1
        from public.services s
        join public.service_providers sp on sp.id = s.provider_id
        where s.id = report_target_id
          and s.deleted_at is null
          and s.status = 'approved'
          and sp.deleted_at is null
          and sp.status = 'approved'
          and public.is_real_active_profile(sp.owner_id)
      )
    )
    when report_target_type = 'service_listing' then exists (
      select 1
      from public.service_listings sl
      join public.service_providers sp on sp.id = sl.provider_id
      where sl.id = report_target_id
        and sl.status in ('pending_review', 'active')
        and sp.deleted_at is null
        and sp.status = 'approved'
        and public.is_real_active_profile(sp.owner_id)
    )
    when report_target_type = 'service_review' then exists (
      select 1
      from public.service_reviews sr
      join public.services s on s.id = sr.service_id
      join public.service_providers sp on sp.id = s.provider_id
      where sr.id = report_target_id
        and sr.deleted_at is null
        and sr.status = 'approved'
        and s.deleted_at is null
        and s.status = 'approved'
        and sp.deleted_at is null
        and sp.status = 'approved'
        and public.is_real_active_profile(sr.reviewer_id)
        and public.is_real_active_profile(sp.owner_id)
    )
    when report_target_type = 'conversation' then exists (
      select 1
      from public.conversations c
      where c.id = report_target_id
        and c.deleted_at is null
        and not exists (
          select 1
          from public.conversation_members cm
          where cm.conversation_id = c.id
            and not public.is_real_active_profile(cm.user_id)
        )
    )
    when report_target_type = 'message' then exists (
      select 1
      from public.messages m
      join public.conversations c on c.id = m.conversation_id
      where m.id = report_target_id
        and m.deleted_at is null
        and c.deleted_at is null
        and public.is_real_active_profile(m.sender_id)
        and not exists (
          select 1
          from public.conversation_members cm
          where cm.conversation_id = c.id
            and not public.is_real_active_profile(cm.user_id)
        )
    )
    else false
  end
$$;

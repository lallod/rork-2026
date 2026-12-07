-- Service contact bridge: a service requester and provider owner can start a
-- conversation after a real service contact request exists between them.

create or replace function public.can_start_dating_conversation(target_user_id uuid, requester_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  with actor as (
    select auth.uid() as actor_user_id
  )
  select
    (requester_user_id is null or requester_user_id = actor_user_id)
    and actor_user_id is not null
    and target_user_id is not null
    and actor_user_id <> target_user_id
    and public.profile_meets_minimum_completion(actor_user_id)
    and not public.has_block_between(actor_user_id, target_user_id)
    and (
      (
        public.can_view_public_profile(target_user_id, actor_user_id)
        and (
          exists (
            select 1
            from public.matches m
            where m.unmatched_at is null
              and (
                (m.user_a_id = actor_user_id and m.user_b_id = target_user_id)
                or (m.user_a_id = target_user_id and m.user_b_id = actor_user_id)
              )
          )
          or exists (
            select 1
            from public.message_requests mr
            where mr.status = 'accepted'
              and (
                (mr.sender_id = actor_user_id and mr.receiver_id = target_user_id)
                or (mr.sender_id = target_user_id and mr.receiver_id = actor_user_id)
              )
          )
        )
      )
      or exists (
        select 1
        from public.service_contacts sc
        join public.services s on s.id = sc.service_id
        join public.service_providers sp on sp.id = s.provider_id
        where s.deleted_at is null
          and s.status = 'approved'
          and sp.deleted_at is null
          and sp.status = 'approved'
          and public.is_real_active_profile(sp.owner_id)
          and public.is_real_active_profile(sc.requester_id)
          and (
            (sc.requester_id = actor_user_id and sp.owner_id = target_user_id)
            or (sc.requester_id = target_user_id and sp.owner_id = actor_user_id)
          )
      )
    )
  from actor;
$$;

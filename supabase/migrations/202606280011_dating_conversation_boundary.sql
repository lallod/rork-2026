-- Dating chat rule: a direct dating conversation can only be created when the
-- pair already matched or when a message request was accepted.

create or replace function public.can_start_dating_conversation(target_user_id uuid, requester_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    requester_user_id is not null
    and target_user_id is not null
    and requester_user_id <> target_user_id
    and public.profile_meets_minimum_completion(requester_user_id)
    and public.can_view_public_profile(target_user_id, requester_user_id)
    and not public.has_block_between(requester_user_id, target_user_id)
    and (
      exists (
        select 1
        from public.matches m
        where m.unmatched_at is null
          and (
            (m.user_a_id = requester_user_id and m.user_b_id = target_user_id)
            or (m.user_a_id = target_user_id and m.user_b_id = requester_user_id)
          )
      )
      or exists (
        select 1
        from public.message_requests mr
        where mr.status = 'accepted'
          and (
            (mr.sender_id = requester_user_id and mr.receiver_id = target_user_id)
            or (mr.sender_id = target_user_id and mr.receiver_id = requester_user_id)
          )
      )
    );
$$;

create or replace function public.create_dating_conversation(target_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  requester_user_id uuid := auth.uid();
  existing_conversation_id uuid;
  created_conversation_id uuid;
  related_match_id uuid;
begin
  if not public.can_start_dating_conversation(target_user_id, requester_user_id) then
    raise exception 'Dating conversation requires a match or accepted message request'
      using errcode = '42501';
  end if;

  select cm_requester.conversation_id
    into existing_conversation_id
  from public.conversation_members cm_requester
  join public.conversation_members cm_target
    on cm_target.conversation_id = cm_requester.conversation_id
  join public.conversations c
    on c.id = cm_requester.conversation_id
  where cm_requester.user_id = requester_user_id
    and cm_target.user_id = target_user_id
    and c.deleted_at is null
  order by c.created_at asc
  limit 1;

  if existing_conversation_id is not null then
    return existing_conversation_id;
  end if;

  select m.id
    into related_match_id
  from public.matches m
  where m.unmatched_at is null
    and (
      (m.user_a_id = requester_user_id and m.user_b_id = target_user_id)
      or (m.user_a_id = target_user_id and m.user_b_id = requester_user_id)
    )
  order by m.created_at asc
  limit 1;

  insert into public.conversations(match_id)
  values (related_match_id)
  returning id into created_conversation_id;

  insert into public.conversation_members(conversation_id, user_id)
  values
    (created_conversation_id, requester_user_id),
    (created_conversation_id, target_user_id)
  on conflict do nothing;

  return created_conversation_id;
end;
$$;

grant execute on function public.can_start_dating_conversation(uuid, uuid) to authenticated;
grant execute on function public.create_dating_conversation(uuid) to authenticated;

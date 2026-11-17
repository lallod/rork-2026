-- Create a real match only when both users have liked or super-liked each other.

create or replace function public.create_match_from_dating_action(
  target_user_id uuid,
  requester_user_id uuid default auth.uid()
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  actor_user_id uuid := auth.uid();
  left_user_id uuid;
  right_user_id uuid;
  created_match_id uuid;
  has_actor_like boolean;
  has_reciprocal_like boolean;
begin
  if requester_user_id is not null and requester_user_id <> actor_user_id then
    return null;
  end if;

  if actor_user_id is null or target_user_id is null or actor_user_id = target_user_id then
    return null;
  end if;

  if public.has_block_between(actor_user_id, target_user_id) then
    return null;
  end if;

  if not public.profile_meets_minimum_completion(actor_user_id)
    or not public.profile_meets_minimum_completion(target_user_id)
    or not public.can_view_public_profile(target_user_id, actor_user_id) then
    return null;
  end if;

  select exists (
    select 1
    from public.dating_actions da
    where da.actor_id = actor_user_id
      and da.target_id = target_user_id
      and da.action in ('like', 'superlike')
  ) into has_actor_like;

  if not has_actor_like then
    return null;
  end if;

  select exists (
    select 1
    from public.dating_actions da
    where da.actor_id = target_user_id
      and da.target_id = actor_user_id
      and da.action in ('like', 'superlike')
  ) into has_reciprocal_like;

  if not has_reciprocal_like then
    return null;
  end if;

  if actor_user_id::text < target_user_id::text then
    left_user_id := actor_user_id;
    right_user_id := target_user_id;
  else
    left_user_id := target_user_id;
    right_user_id := actor_user_id;
  end if;

  insert into public.matches(user_a_id, user_b_id, unmatched_at)
  values (left_user_id, right_user_id, null)
  on conflict (user_a_id, user_b_id)
  do update set unmatched_at = null
  returning id into created_match_id;

  return created_match_id;
end;
$$;

create or replace function public.unmatch_dating_pair(
  target_user_id uuid,
  requester_user_id uuid default auth.uid()
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  actor_user_id uuid := auth.uid();
begin
  if requester_user_id is not null and requester_user_id <> actor_user_id then
    return;
  end if;

  if actor_user_id is null or target_user_id is null or actor_user_id = target_user_id then
    return;
  end if;

  update public.matches
  set unmatched_at = now()
  where unmatched_at is null
    and (
      (user_a_id = actor_user_id and user_b_id = target_user_id)
      or (user_a_id = target_user_id and user_b_id = actor_user_id)
    );
end;
$$;

grant execute on function public.create_match_from_dating_action(uuid, uuid) to authenticated;
grant execute on function public.unmatch_dating_pair(uuid, uuid) to authenticated;

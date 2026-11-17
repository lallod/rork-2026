-- Clean up active relationship edges when a profile becomes unavailable.

create or replace function public.is_unavailable_relationship_profile(profile_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.user_id = profile_user_id
      and (
        p.deleted_at is not null
        or p.status in ('deleted', 'hidden')
        or coalesce(p.is_synthetic_user, false) = true
      )
  )
$$;

create or replace function public.cleanup_profile_relationship_dependents()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_unavailable_relationship_profile(new.user_id) then
    return new;
  end if;

  update public.profile_follows
  set deleted_at = coalesce(deleted_at, now())
  where deleted_at is null
    and (follower_id = new.user_id or followed_id = new.user_id);

  update public.profile_connections
  set deleted_at = coalesce(deleted_at, now()),
      status = 'removed',
      updated_at = now()
  where deleted_at is null
    and (requester_id = new.user_id or receiver_id = new.user_id);

  delete from public.dating_actions
  where actor_id = new.user_id
     or target_id = new.user_id;

  update public.matches
  set unmatched_at = coalesce(unmatched_at, now())
  where unmatched_at is null
    and (user_a_id = new.user_id or user_b_id = new.user_id);

  update public.conversations c
  set deleted_at = coalesce(c.deleted_at, now())
  where c.deleted_at is null
    and exists (
      select 1
      from public.conversation_members cm
      where cm.conversation_id = c.id
        and cm.user_id = new.user_id
    );

  update public.messages m
  set deleted_at = coalesce(m.deleted_at, now())
  where m.deleted_at is null
    and (
      m.sender_id = new.user_id
      or exists (
        select 1
        from public.conversation_members cm
        where cm.conversation_id = m.conversation_id
          and cm.user_id = new.user_id
      )
    );

  update public.message_requests
  set status = 'removed',
      updated_at = now()
  where status = 'pending'
    and (sender_id = new.user_id or receiver_id = new.user_id);

  update public.service_reviews
  set deleted_at = coalesce(deleted_at, now()),
      status = 'hidden'
  where deleted_at is null
    and reviewer_id = new.user_id;

  delete from public.service_contacts
  where requester_id = new.user_id;

  return new;
end;
$$;

drop trigger if exists profiles_relationship_dependents_cleanup on public.profiles;
create trigger profiles_relationship_dependents_cleanup
after update of status, deleted_at, is_synthetic_user on public.profiles
for each row
when (
  new.deleted_at is not null
  or new.status in ('deleted', 'hidden')
  or coalesce(new.is_synthetic_user, false) = true
)
execute function public.cleanup_profile_relationship_dependents();

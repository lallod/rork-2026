-- Reject new active user activity from unavailable profiles or against unavailable targets.

create or replace function public.require_real_active_profile(profile_user_id uuid, context_label text)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_real_active_profile(profile_user_id) then
    raise exception '% requires an active real profile.', context_label;
  end if;
end;
$$;

create or replace function public.guard_dating_action_visible_profiles()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.require_real_active_profile(new.actor_id, 'Dating action actor');
  perform public.require_real_active_profile(new.target_id, 'Dating action target');

  if new.actor_id = new.target_id then
    raise exception 'Dating action actor and target must be different profiles.';
  end if;

  return new;
end;
$$;

drop trigger if exists dating_actions_visible_profiles_guard on public.dating_actions;
create trigger dating_actions_visible_profiles_guard
before insert or update of actor_id, target_id on public.dating_actions
for each row
execute function public.guard_dating_action_visible_profiles();

create or replace function public.guard_profile_follow_visible_profiles()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null then
    return new;
  end if;

  perform public.require_real_active_profile(new.follower_id, 'Profile follow follower');
  perform public.require_real_active_profile(new.followed_id, 'Profile follow target');

  return new;
end;
$$;

drop trigger if exists profile_follows_visible_profiles_guard on public.profile_follows;
create trigger profile_follows_visible_profiles_guard
before insert or update of follower_id, followed_id, deleted_at on public.profile_follows
for each row
execute function public.guard_profile_follow_visible_profiles();

create or replace function public.guard_profile_connection_visible_profiles()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null or new.status not in ('pending', 'accepted') then
    return new;
  end if;

  perform public.require_real_active_profile(new.requester_id, 'Profile connection requester');
  perform public.require_real_active_profile(new.receiver_id, 'Profile connection receiver');

  return new;
end;
$$;

drop trigger if exists profile_connections_visible_profiles_guard on public.profile_connections;
create trigger profile_connections_visible_profiles_guard
before insert or update of requester_id, receiver_id, status, deleted_at on public.profile_connections
for each row
execute function public.guard_profile_connection_visible_profiles();

create or replace function public.guard_message_request_visible_profiles()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status not in ('pending', 'accepted') then
    return new;
  end if;

  perform public.require_real_active_profile(new.sender_id, 'Message request sender');
  perform public.require_real_active_profile(new.receiver_id, 'Message request receiver');

  return new;
end;
$$;

drop trigger if exists message_requests_visible_profiles_guard on public.message_requests;
create trigger message_requests_visible_profiles_guard
before insert or update of sender_id, receiver_id, status on public.message_requests
for each row
execute function public.guard_message_request_visible_profiles();

create or replace function public.guard_match_visible_profiles()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.unmatched_at is not null then
    return new;
  end if;

  perform public.require_real_active_profile(new.user_a_id, 'Match user A');
  perform public.require_real_active_profile(new.user_b_id, 'Match user B');

  return new;
end;
$$;

drop trigger if exists matches_visible_profiles_guard on public.matches;
create trigger matches_visible_profiles_guard
before insert or update of user_a_id, user_b_id, unmatched_at on public.matches
for each row
execute function public.guard_match_visible_profiles();

create or replace function public.guard_conversation_member_visible_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.require_real_active_profile(new.user_id, 'Conversation member');

  if not exists (
    select 1
    from public.conversations c
    where c.id = new.conversation_id
      and c.deleted_at is null
  ) then
    raise exception 'Conversation member requires an active conversation.';
  end if;

  return new;
end;
$$;

drop trigger if exists conversation_members_visible_profile_guard on public.conversation_members;
create trigger conversation_members_visible_profile_guard
before insert or update of conversation_id, user_id on public.conversation_members
for each row
execute function public.guard_conversation_member_visible_profile();

create or replace function public.guard_message_visible_sender_and_conversation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null then
    return new;
  end if;

  perform public.require_real_active_profile(new.sender_id, 'Message sender');

  if not exists (
    select 1
    from public.conversations c
    where c.id = new.conversation_id
      and c.deleted_at is null
  ) then
    raise exception 'Message requires an active conversation.';
  end if;

  if not exists (
    select 1
    from public.conversation_members cm
    where cm.conversation_id = new.conversation_id
      and cm.user_id = new.sender_id
  ) then
    raise exception 'Message sender must be a conversation member.';
  end if;

  return new;
end;
$$;

drop trigger if exists messages_visible_sender_conversation_guard on public.messages;
create trigger messages_visible_sender_conversation_guard
before insert or update of conversation_id, sender_id, deleted_at on public.messages
for each row
execute function public.guard_message_visible_sender_and_conversation();

create or replace function public.guard_post_comment_visible_target()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null or new.status not in ('pending', 'approved') then
    return new;
  end if;

  perform public.require_real_active_profile(new.author_id, 'Post comment author');

  if not public.is_visible_moderation_target('post', new.post_id) then
    raise exception 'Post comment target is not visible.';
  end if;

  return new;
end;
$$;

drop trigger if exists post_comments_visible_target_guard on public.post_comments;
create trigger post_comments_visible_target_guard
before insert or update of post_id, author_id, status, deleted_at on public.post_comments
for each row
execute function public.guard_post_comment_visible_target();

create or replace function public.guard_post_reaction_visible_target()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.require_real_active_profile(new.user_id, 'Post reaction user');

  if not public.is_visible_moderation_target('post', new.post_id) then
    raise exception 'Post reaction target is not visible.';
  end if;

  return new;
end;
$$;

drop trigger if exists post_reactions_visible_target_guard on public.post_reactions;
create trigger post_reactions_visible_target_guard
before insert or update of post_id, user_id on public.post_reactions
for each row
execute function public.guard_post_reaction_visible_target();

create or replace function public.guard_post_comment_reaction_visible_target()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.require_real_active_profile(new.user_id, 'Post comment reaction user');

  if not public.is_visible_moderation_target('post_comment', new.comment_id) then
    raise exception 'Post comment reaction target is not visible.';
  end if;

  return new;
end;
$$;

drop trigger if exists post_comment_reactions_visible_target_guard on public.post_comment_reactions;
create trigger post_comment_reactions_visible_target_guard
before insert or update of comment_id, user_id on public.post_comment_reactions
for each row
execute function public.guard_post_comment_reaction_visible_target();

create or replace function public.guard_story_reaction_visible_target()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.require_real_active_profile(new.user_id, 'Story reaction user');

  if not public.is_visible_moderation_target('story', new.story_id) then
    raise exception 'Story reaction target is not visible.';
  end if;

  return new;
end;
$$;

drop trigger if exists story_reactions_visible_target_guard on public.story_reactions;
create trigger story_reactions_visible_target_guard
before insert or update of story_id, user_id on public.story_reactions
for each row
execute function public.guard_story_reaction_visible_target();

create or replace function public.guard_event_rsvp_visible_target()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.require_real_active_profile(new.user_id, 'Event RSVP user');

  if not public.is_visible_moderation_target('event', new.event_id) then
    raise exception 'Event RSVP target is not visible.';
  end if;

  return new;
end;
$$;

drop trigger if exists event_rsvps_visible_target_guard on public.event_rsvps;
create trigger event_rsvps_visible_target_guard
before insert or update of event_id, user_id on public.event_rsvps
for each row
execute function public.guard_event_rsvp_visible_target();

create or replace function public.guard_service_contact_visible_target()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.require_real_active_profile(new.requester_id, 'Service contact requester');

  if not public.is_visible_saved_item('service', new.service_id) then
    raise exception 'Service contact target is not visible.';
  end if;

  return new;
end;
$$;

drop trigger if exists service_contacts_visible_target_guard on public.service_contacts;
create trigger service_contacts_visible_target_guard
before insert or update of service_id, requester_id on public.service_contacts
for each row
execute function public.guard_service_contact_visible_target();

create or replace function public.guard_service_review_visible_target()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null or new.status not in ('pending', 'approved') then
    return new;
  end if;

  perform public.require_real_active_profile(new.reviewer_id, 'Service review reviewer');

  if not public.is_visible_saved_item('service', new.service_id) then
    raise exception 'Service review target is not visible.';
  end if;

  return new;
end;
$$;

drop trigger if exists service_reviews_visible_target_guard on public.service_reviews;
create trigger service_reviews_visible_target_guard
before insert or update of service_id, reviewer_id, status, deleted_at on public.service_reviews
for each row
execute function public.guard_service_review_visible_target();

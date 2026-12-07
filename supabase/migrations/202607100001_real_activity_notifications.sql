-- Real activity notifications for the Supabase-native production path.
-- These triggers create in-app notifications from real rows only.

create or replace function public.profile_display_name(profile_user_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(nullif(trim(display_name), ''), 'KurdLove member')
  from public.profiles
  where user_id = profile_user_id
    and deleted_at is null
  limit 1
$$;

create or replace function public.create_real_activity_notification(
  recipient_user_id uuid,
  notification_type text,
  notification_title text,
  notification_body text,
  notification_data jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  created_notification_id uuid;
begin
  if recipient_user_id is null
    or notification_type is null
    or nullif(trim(notification_title), '') is null then
    return null;
  end if;

  if not exists (
    select 1
    from public.profiles p
    where p.user_id = recipient_user_id
      and p.deleted_at is null
      and p.status <> 'deleted'
  ) then
    return null;
  end if;

  insert into public.notifications(user_id, type, title, body, data)
  values (
    recipient_user_id,
    notification_type,
    notification_title,
    notification_body,
    coalesce(notification_data, '{}'::jsonb)
  )
  returning id into created_notification_id;

  return created_notification_id;
end;
$$;

create or replace function public.notify_profile_follow()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  actor_name text;
begin
  if new.deleted_at is not null or new.follower_id = new.followed_id then
    return new;
  end if;

  actor_name := public.profile_display_name(new.follower_id);

  perform public.create_real_activity_notification(
    new.followed_id,
    'follow',
    'New follower',
    actor_name || ' followed you.',
    jsonb_build_object(
      'entityType', 'profile',
      'entityId', new.follower_id,
      'entityTitle', actor_name
    )
  );

  return new;
end;
$$;

drop trigger if exists profile_follows_insert_real_activity_notification on public.profile_follows;
create trigger profile_follows_insert_real_activity_notification
after insert on public.profile_follows
for each row
when (new.deleted_at is null)
execute function public.notify_profile_follow();

drop trigger if exists profile_follows_restore_real_activity_notification on public.profile_follows;
create trigger profile_follows_restore_real_activity_notification
after update of deleted_at on public.profile_follows
for each row
when (new.deleted_at is null and old.deleted_at is not null)
execute function public.notify_profile_follow();

create or replace function public.notify_profile_connection()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  actor_name text;
begin
  if new.deleted_at is not null
    or new.status <> 'accepted'
    or new.requester_id = new.receiver_id then
    return new;
  end if;

  actor_name := public.profile_display_name(new.requester_id);

  perform public.create_real_activity_notification(
    new.receiver_id,
    'connect',
    'New connection',
    actor_name || ' connected with you.',
    jsonb_build_object(
      'entityType', 'profile',
      'entityId', new.requester_id,
      'entityTitle', actor_name
    )
  );

  return new;
end;
$$;

drop trigger if exists profile_connections_insert_real_activity_notification on public.profile_connections;
create trigger profile_connections_insert_real_activity_notification
after insert on public.profile_connections
for each row
when (new.deleted_at is null and new.status = 'accepted')
execute function public.notify_profile_connection();

drop trigger if exists profile_connections_accept_real_activity_notification on public.profile_connections;
create trigger profile_connections_accept_real_activity_notification
after update of status, deleted_at on public.profile_connections
for each row
when (new.deleted_at is null and new.status = 'accepted' and (old.deleted_at is not null or old.status <> 'accepted'))
execute function public.notify_profile_connection();

create or replace function public.notify_post_comment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  post_author_id uuid;
  post_title text;
  actor_name text;
begin
  if new.deleted_at is not null or new.status <> 'approved' then
    return new;
  end if;

  select p.author_id, left(p.body, 80)
  into post_author_id, post_title
  from public.posts p
  where p.id = new.post_id
    and p.deleted_at is null;

  if post_author_id is null or post_author_id = new.author_id then
    return new;
  end if;

  actor_name := public.profile_display_name(new.author_id);

  perform public.create_real_activity_notification(
    post_author_id,
    'comment',
    'New comment',
    actor_name || ' commented on your post.',
    jsonb_build_object(
      'entityType', 'post',
      'entityId', new.post_id,
      'entityTitle', post_title,
      'actorId', new.author_id
    )
  );

  return new;
end;
$$;

drop trigger if exists post_comments_real_activity_notification on public.post_comments;
create trigger post_comments_real_activity_notification
after insert on public.post_comments
for each row
execute function public.notify_post_comment();

create or replace function public.notify_post_reaction()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  post_author_id uuid;
  post_title text;
  actor_name text;
begin
  select p.author_id, left(p.body, 80)
  into post_author_id, post_title
  from public.posts p
  where p.id = new.post_id
    and p.deleted_at is null;

  if post_author_id is null or post_author_id = new.user_id then
    return new;
  end if;

  actor_name := public.profile_display_name(new.user_id);

  perform public.create_real_activity_notification(
    post_author_id,
    'like',
    'New post like',
    actor_name || ' liked your post.',
    jsonb_build_object(
      'entityType', 'post',
      'entityId', new.post_id,
      'entityTitle', post_title,
      'actorId', new.user_id
    )
  );

  return new;
end;
$$;

drop trigger if exists post_reactions_real_activity_notification on public.post_reactions;
create trigger post_reactions_real_activity_notification
after insert on public.post_reactions
for each row
execute function public.notify_post_reaction();

create or replace function public.notify_post_comment_reaction()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  comment_author_id uuid;
  source_post_id uuid;
  actor_name text;
begin
  select pc.author_id, pc.post_id
  into comment_author_id, source_post_id
  from public.post_comments pc
  where pc.id = new.comment_id
    and pc.deleted_at is null;

  if comment_author_id is null or comment_author_id = new.user_id then
    return new;
  end if;

  actor_name := public.profile_display_name(new.user_id);

  perform public.create_real_activity_notification(
    comment_author_id,
    'like',
    'New comment like',
    actor_name || ' liked your comment.',
    jsonb_build_object(
      'entityType', 'post',
      'entityId', source_post_id,
      'actorId', new.user_id
    )
  );

  return new;
end;
$$;

drop trigger if exists post_comment_reactions_real_activity_notification on public.post_comment_reactions;
create trigger post_comment_reactions_real_activity_notification
after insert on public.post_comment_reactions
for each row
execute function public.notify_post_comment_reaction();

create or replace function public.notify_story_reaction()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  story_author_id uuid;
  actor_name text;
begin
  select s.author_id
  into story_author_id
  from public.stories s
  where s.id = new.story_id
    and s.deleted_at is null;

  if story_author_id is null or story_author_id = new.user_id then
    return new;
  end if;

  actor_name := public.profile_display_name(new.user_id);

  perform public.create_real_activity_notification(
    story_author_id,
    'like',
    'New story like',
    actor_name || ' liked your story.',
    jsonb_build_object(
      'entityType', 'profile',
      'entityId', new.user_id,
      'entityTitle', actor_name,
      'storyId', new.story_id
    )
  );

  return new;
end;
$$;

drop trigger if exists story_reactions_real_activity_notification on public.story_reactions;
create trigger story_reactions_real_activity_notification
after insert on public.story_reactions
for each row
execute function public.notify_story_reaction();

create or replace function public.notify_message_recipients()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  actor_name text;
  member record;
begin
  actor_name := public.profile_display_name(new.sender_id);

  for member in
    select cm.user_id
    from public.conversation_members cm
    where cm.conversation_id = new.conversation_id
      and cm.user_id <> new.sender_id
  loop
    perform public.create_real_activity_notification(
      member.user_id,
      'connect',
      'New message',
      actor_name || ' sent you a message.',
      jsonb_build_object(
        'entityType', 'profile',
        'entityId', new.sender_id,
        'entityTitle', actor_name,
        'conversationId', new.conversation_id
      )
    );
  end loop;

  return new;
end;
$$;

drop trigger if exists messages_real_activity_notification on public.messages;
create trigger messages_real_activity_notification
after insert on public.messages
for each row
execute function public.notify_message_recipients();

create or replace function public.notify_match_users()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  user_a_name text;
  user_b_name text;
begin
  if new.unmatched_at is not null then
    return new;
  end if;

  user_a_name := public.profile_display_name(new.user_a_id);
  user_b_name := public.profile_display_name(new.user_b_id);

  perform public.create_real_activity_notification(
    new.user_a_id,
    'connect',
    'New match',
    'You matched with ' || user_b_name || '.',
    jsonb_build_object(
      'entityType', 'profile',
      'entityId', new.user_b_id,
      'entityTitle', user_b_name,
      'matchId', new.id
    )
  );

  perform public.create_real_activity_notification(
    new.user_b_id,
    'connect',
    'New match',
    'You matched with ' || user_a_name || '.',
    jsonb_build_object(
      'entityType', 'profile',
      'entityId', new.user_a_id,
      'entityTitle', user_a_name,
      'matchId', new.id
    )
  );

  return new;
end;
$$;

drop trigger if exists matches_insert_real_activity_notification on public.matches;
create trigger matches_insert_real_activity_notification
after insert on public.matches
for each row
when (new.unmatched_at is null)
execute function public.notify_match_users();

drop trigger if exists matches_rematch_real_activity_notification on public.matches;
create trigger matches_rematch_real_activity_notification
after update of unmatched_at on public.matches
for each row
when (new.unmatched_at is null and old.unmatched_at is not null)
execute function public.notify_match_users();

create or replace function public.notify_question_answer()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  question_author_id uuid;
  question_title text;
  actor_name text;
begin
  if new.deleted_at is not null or new.status <> 'approved' then
    return new;
  end if;

  select q.author_id, q.title
  into question_author_id, question_title
  from public.questions q
  where q.id = new.question_id
    and q.deleted_at is null;

  if question_author_id is null or question_author_id = new.author_id then
    return new;
  end if;

  actor_name := public.profile_display_name(new.author_id);

  perform public.create_real_activity_notification(
    question_author_id,
    'answer',
    'New answer',
    actor_name || ' answered your question.',
    jsonb_build_object(
      'entityType', 'question',
      'entityId', new.question_id,
      'entityTitle', question_title,
      'actorId', new.author_id
    )
  );

  return new;
end;
$$;

drop trigger if exists answers_real_activity_notification on public.answers;
create trigger answers_real_activity_notification
after insert on public.answers
for each row
execute function public.notify_question_answer();

create or replace function public.notify_event_rsvp()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  event_organizer_id uuid;
  event_title text;
  actor_name text;
begin
  if new.status <> 'going' then
    return new;
  end if;

  select e.organizer_id, e.title
  into event_organizer_id, event_title
  from public.events e
  where e.id = new.event_id
    and e.deleted_at is null;

  if event_organizer_id is null or event_organizer_id = new.user_id then
    return new;
  end if;

  actor_name := public.profile_display_name(new.user_id);

  perform public.create_real_activity_notification(
    event_organizer_id,
    'event',
    'New RSVP',
    actor_name || ' RSVP’d to your event.',
    jsonb_build_object(
      'entityType', 'event',
      'entityId', new.event_id,
      'entityTitle', event_title,
      'actorId', new.user_id
    )
  );

  return new;
end;
$$;

drop trigger if exists event_rsvps_insert_real_activity_notification on public.event_rsvps;
create trigger event_rsvps_insert_real_activity_notification
after insert on public.event_rsvps
for each row
when (new.status = 'going')
execute function public.notify_event_rsvp();

drop trigger if exists event_rsvps_going_real_activity_notification on public.event_rsvps;
create trigger event_rsvps_going_real_activity_notification
after update of status on public.event_rsvps
for each row
when (new.status = 'going' and old.status <> 'going')
execute function public.notify_event_rsvp();

create or replace function public.notify_service_review()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  provider_owner_id uuid;
  provider_id uuid;
  service_title text;
  actor_name text;
begin
  if new.deleted_at is not null then
    return new;
  end if;

  select sp.owner_id, sp.id, s.title
  into provider_owner_id, provider_id, service_title
  from public.services s
  join public.service_providers sp on sp.id = s.provider_id
  where s.id = new.service_id
    and s.deleted_at is null
    and sp.deleted_at is null;

  if provider_owner_id is null or provider_owner_id = new.reviewer_id then
    return new;
  end if;

  actor_name := public.profile_display_name(new.reviewer_id);

  perform public.create_real_activity_notification(
    provider_owner_id,
    'service',
    'New service review',
    actor_name || ' reviewed your service.',
    jsonb_build_object(
      'entityType', 'service',
      'entityId', provider_id,
      'entityTitle', service_title,
      'actorId', new.reviewer_id,
      'reviewId', new.id
    )
  );

  return new;
end;
$$;

drop trigger if exists service_reviews_real_activity_notification on public.service_reviews;
create trigger service_reviews_real_activity_notification
after insert on public.service_reviews
for each row
execute function public.notify_service_review();

-- Keep notification type names precise for app routing and filters.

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
      'message',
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
    'match',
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
    'match',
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

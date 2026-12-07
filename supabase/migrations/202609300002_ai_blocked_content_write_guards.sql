-- Preserve existing read/deletion contracts; reject new interactions with personally blocked AI authors.

CREATE OR REPLACE FUNCTION public.create_beta_synthetic_post_comment(post_activity_id_value uuid, body_value text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  current_user_id uuid := auth.uid();
  clean_body text := trim(coalesce(body_value, ''));
  created_comment public.beta_synthetic_post_comments;
begin
  if current_user_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  perform public.require_real_active_profile(current_user_id, 'Comment author');

  if char_length(clean_body) < 1 or char_length(clean_body) > 1000 then
    raise exception 'Comment must contain between 1 and 1000 characters.' using errcode = '22023';
  end if;

  if not exists (
    select 1
    from public.beta_synthetic_activities activity
    join public.beta_synthetic_activity_settings settings
      on settings.singleton = true and settings.enabled = true
    where activity.id = post_activity_id_value
      and activity.activity_type = 'post'
      and activity.status = 'available'
      and activity.visible_to_users = true
      and public.is_visible_beta_synthetic_activity(activity.id, array['post'])
  ) then
    raise exception 'AI test post is not available.' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.beta_synthetic_activities target_activity
    join public.beta_synthetic_profile_interactions own_block
      on own_block.profile_id = target_activity.actor_profile_id
      and own_block.user_id = current_user_id
      and own_block.interaction_type = 'block'
    where target_activity.id = post_activity_id_value
  ) then
    raise exception 'AI test post is not available.' using errcode = '42501';
  end if;

  insert into public.beta_synthetic_post_comments (post_activity_id, author_id, body)
  values (post_activity_id_value, current_user_id, clean_body)
  returning * into created_comment;

  return jsonb_build_object(
    'id', created_comment.id::text,
    'postId', 'ai:' || created_comment.post_activity_id::text,
    'authorId', created_comment.author_id::text,
    'body', created_comment.body,
    'likes', 0,
    'liked', false,
    'createdAt', created_comment.created_at
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_beta_synthetic_question_answer(question_activity_id_value uuid, body_value text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  current_user_id uuid := auth.uid();
  clean_body text := trim(coalesce(body_value, ''));
  created_answer public.beta_synthetic_question_answers;
begin
  if current_user_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  perform public.require_real_active_profile(current_user_id, 'Answer author');
  if not public.is_visible_beta_synthetic_activity(question_activity_id_value, array['question']) then
    raise exception 'AI test question is not available.' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.beta_synthetic_activities target_activity
    join public.beta_synthetic_profile_interactions own_block
      on own_block.profile_id = target_activity.actor_profile_id
      and own_block.user_id = current_user_id
      and own_block.interaction_type = 'block'
    where target_activity.id = question_activity_id_value
  ) then
    raise exception 'AI test question is not available.' using errcode = '42501';
  end if;

  if char_length(clean_body) < 1 or char_length(clean_body) > 2000 then
    raise exception 'Answer must contain between 1 and 2000 characters.' using errcode = '22023';
  end if;

  insert into public.beta_synthetic_question_answers (question_activity_id, author_id, body)
  values (question_activity_id_value, current_user_id, clean_body)
  returning * into created_answer;

  return jsonb_build_object(
    'id', created_answer.id::text,
    'questionId', 'ai:' || created_answer.question_activity_id::text,
    'authorId', created_answer.author_id::text,
    'body', created_answer.body,
    'likes', 0,
    'createdAt', created_answer.created_at,
    'status', 'published'
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.upsert_beta_synthetic_service_review(service_activity_id_value uuid, body_value text, rating_value integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  current_user_id uuid := auth.uid();
  clean_body text := trim(coalesce(body_value, ''));
  saved_review public.beta_synthetic_service_reviews;
begin
  if current_user_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  perform public.require_real_active_profile(current_user_id, 'Service reviewer');
  if not public.is_visible_beta_synthetic_activity(service_activity_id_value, array['service']) then
    raise exception 'AI test service is not available.' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.beta_synthetic_activities target_activity
    join public.beta_synthetic_profile_interactions own_block
      on own_block.profile_id = target_activity.actor_profile_id
      and own_block.user_id = current_user_id
      and own_block.interaction_type = 'block'
    where target_activity.id = service_activity_id_value
  ) then
    raise exception 'AI test service is not available.' using errcode = '42501';
  end if;

  if coalesce(rating_value, 0) not between 1 and 5 then
    raise exception 'Rating must be between 1 and 5.' using errcode = '22023';
  end if;
  if char_length(clean_body) < 4 or char_length(clean_body) > 2000 then
    raise exception 'Review must contain between 4 and 2000 characters.' using errcode = '22023';
  end if;

  insert into public.beta_synthetic_service_reviews (
    service_activity_id, reviewer_id, rating, body, status, deleted_at, updated_at
  ) values (
    service_activity_id_value, current_user_id, rating_value, clean_body, 'approved', null, now()
  )
  on conflict (service_activity_id, reviewer_id) do update
  set rating = excluded.rating,
      body = excluded.body,
      status = 'approved',
      deleted_at = null,
      updated_at = now()
  returning * into saved_review;

  return jsonb_build_object(
    'id', saved_review.id::text,
    'serviceId', 'ai:' || saved_review.service_activity_id::text,
    'authorId', saved_review.reviewer_id::text,
    'rating', saved_review.rating,
    'body', saved_review.body,
    'createdAt', saved_review.created_at,
    'status', 'published'
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_beta_synthetic_post_comment_reaction(post_activity_id_value uuid, comment_id_value uuid, liked_value boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  current_user_id uuid := auth.uid();
  reaction_count integer;
begin
  if current_user_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  perform public.require_real_active_profile(current_user_id, 'Comment reaction user');

  if not exists (
    select 1
    from public.beta_synthetic_post_comments item
    join public.beta_synthetic_activities activity on activity.id = item.post_activity_id
    join public.beta_synthetic_activity_settings settings
      on settings.singleton = true and settings.enabled = true
    where item.id = comment_id_value
      and item.post_activity_id = post_activity_id_value
      and item.status = 'approved'
      and item.deleted_at is null
      and activity.activity_type = 'post'
      and activity.status = 'available'
      and activity.visible_to_users = true
      and public.is_visible_beta_synthetic_activity(activity.id, array['post'])
      and public.can_view_public_profile(item.author_id)
  ) then
    raise exception 'Comment is not available.' using errcode = '22023';
  end if;

  if coalesce(liked_value, false) and exists (
    select 1 from public.beta_synthetic_activities target_activity
    join public.beta_synthetic_profile_interactions own_block
      on own_block.profile_id = target_activity.actor_profile_id
      and own_block.user_id = current_user_id
      and own_block.interaction_type = 'block'
    where target_activity.id = post_activity_id_value
  ) then
    raise exception 'Comment is not available.' using errcode = '42501';
  end if;

  if coalesce(liked_value, false) then
    insert into public.beta_synthetic_post_comment_reactions (comment_id, user_id)
    values (comment_id_value, current_user_id)
    on conflict (comment_id, user_id) do nothing;
  else
    delete from public.beta_synthetic_post_comment_reactions reaction
    where reaction.comment_id = comment_id_value
      and reaction.user_id = current_user_id;
  end if;

  select count(*)::integer
  into reaction_count
  from public.beta_synthetic_post_comment_reactions reaction
  where reaction.comment_id = comment_id_value;

  return jsonb_build_object(
    'liked', coalesce(liked_value, false),
    'likes', reaction_count
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_beta_synthetic_activity_interaction(activity_id_value uuid, interaction_type_value text, enabled_value boolean, reaction_value text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  current_user_id uuid := auth.uid();
  target_activity_type text;
  clean_interaction text := lower(trim(coalesce(interaction_type_value, '')));
  clean_reaction text := lower(trim(coalesce(reaction_value, 'like')));
  interaction_count integer;
  selected_reaction text;
begin
  if current_user_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  perform public.require_real_active_profile(current_user_id, 'Interaction user');

  -- Return only an own-choice acknowledgement, never unavailable content or totals.
  if enabled_value = false and clean_interaction = 'hide'
    and not public.is_visible_beta_synthetic_activity(activity_id_value, array['post']) then
    delete from public.beta_synthetic_activity_interactions interaction
    where interaction.activity_id = activity_id_value
      and interaction.user_id = current_user_id
      and interaction.interaction_type = 'hide';
    return jsonb_build_object(
      'activityId', 'ai:' || activity_id_value::text,
      'interactionType', clean_interaction,
      'enabled', false,
      'count', 0,
      'reaction', null
    );
  end if;

  select activity.activity_type
  into target_activity_type
  from public.beta_synthetic_activities activity
  where activity.id = activity_id_value
    and public.is_visible_beta_synthetic_activity(activity.id, null)
    and (
      activity.activity_type <> 'post_comment'
      or public.is_visible_beta_synthetic_activity(activity.parent_activity_id, array['post'])
    );

  if target_activity_type is null then
    raise exception 'AI test content is not available.' using errcode = '22023';
  end if;

  if not (
    (target_activity_type = 'post' and clean_interaction in ('like', 'save', 'hide'))
    or (target_activity_type = 'post_comment' and clean_interaction = 'like')
    or (target_activity_type = 'story' and clean_interaction in ('like', 'view'))
    or (target_activity_type = 'question' and clean_interaction = 'save')
    or (target_activity_type = 'event' and clean_interaction in ('save', 'rsvp'))
    or (target_activity_type = 'service' and clean_interaction = 'save')
  ) then
    raise exception 'This interaction is not supported for the AI test content.' using errcode = '22023';
  end if;

  if clean_interaction = 'like' and clean_reaction not in ('like', 'love', 'fire', 'haha', 'wow', 'sad', 'applause', 'thoughtful', 'laugh', 'angry') then
    raise exception 'Unsupported reaction.' using errcode = '22023';
  end if;

  -- Personal blocks stop new public interactions, not removal or private choices.
  if coalesce(enabled_value, false) and clean_interaction in ('like', 'rsvp')
    and exists (
      select 1 from public.beta_synthetic_activities target_activity
      left join public.beta_synthetic_activities parent_activity
        on target_activity.activity_type = 'post_comment'
        and parent_activity.id = target_activity.parent_activity_id
      join public.beta_synthetic_profile_interactions own_block
        on own_block.user_id = current_user_id
        and own_block.interaction_type = 'block'
        and (
          own_block.profile_id = target_activity.actor_profile_id
          or own_block.profile_id = parent_activity.actor_profile_id
        )
      where target_activity.id = activity_id_value
    ) then
    raise exception 'AI test content is not available.' using errcode = '42501';
  end if;

  if coalesce(enabled_value, false) then
    insert into public.beta_synthetic_activity_interactions (
      activity_id, user_id, interaction_type, reaction, updated_at
    ) values (
      activity_id_value,
      current_user_id,
      clean_interaction,
      case when clean_interaction = 'like' then clean_reaction else null end,
      now()
    )
    on conflict (activity_id, user_id, interaction_type) do update
    set reaction = excluded.reaction,
        updated_at = now();
  else
    delete from public.beta_synthetic_activity_interactions interaction
    where interaction.activity_id = activity_id_value
      and interaction.user_id = current_user_id
      and interaction.interaction_type = clean_interaction;
  end if;

  select count(*)::integer
  into interaction_count
  from public.beta_synthetic_activity_interactions interaction
  where interaction.activity_id = activity_id_value
    and interaction.interaction_type = clean_interaction;

  select interaction.reaction
  into selected_reaction
  from public.beta_synthetic_activity_interactions interaction
  where interaction.activity_id = activity_id_value
    and interaction.user_id = current_user_id
    and interaction.interaction_type = clean_interaction;

  return jsonb_build_object(
    'activityId', 'ai:' || activity_id_value::text,
    'interactionType', clean_interaction,
    'enabled', coalesce(enabled_value, false),
    'count', interaction_count,
    'reaction', selected_reaction
  );
end;
$function$;

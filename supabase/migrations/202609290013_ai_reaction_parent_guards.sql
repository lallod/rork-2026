-- AI comment reactions require available parent posts, including their AI authors.
-- Preserve existing unavailable-target errors, reaction contracts and grants.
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
$function$
;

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
$function$
;

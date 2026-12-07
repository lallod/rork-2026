-- Own safety IDs and removal survive AI pauses; public visibility/grants stay unchanged.
CREATE OR REPLACE FUNCTION public.beta_synthetic_user_activity_ids(interaction_type_value text, activity_type_value text DEFAULT NULL::text)
 RETURNS TABLE(activity_id text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select 'ai:' || interaction.activity_id::text
  from public.beta_synthetic_activity_interactions interaction
  join public.beta_synthetic_activities activity on activity.id = interaction.activity_id
  where auth.uid() is not null
    and interaction.user_id = auth.uid()
    and interaction.interaction_type = lower(trim(interaction_type_value))
    and (activity_type_value is null or activity.activity_type = activity_type_value)
    and (
      (interaction.interaction_type = 'hide' and activity.activity_type = 'post')
      or public.is_visible_beta_synthetic_activity(activity.id, null)
    )
    and (
      activity.activity_type not in ('post_comment', 'answer', 'service_review')
      or public.is_visible_beta_synthetic_activity(activity.parent_activity_id,
        case activity.activity_type
          when 'post_comment' then array['post']
          when 'answer' then array['question']
          else array['service']
        end)
    )
  order by interaction.updated_at desc;
$function$;

CREATE OR REPLACE FUNCTION public.beta_synthetic_user_profile_ids(interaction_type_value text)
 RETURNS TABLE(profile_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select interaction.profile_id
  from public.beta_synthetic_profile_interactions interaction
  where auth.uid() is not null
    and interaction.user_id = auth.uid()
    and interaction.interaction_type = lower(trim(interaction_type_value))
    and (
      interaction.interaction_type in ('hide', 'block')
      or public.is_visible_beta_synthetic_profile(interaction.profile_id)
    )
  order by interaction.updated_at desc;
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

CREATE OR REPLACE FUNCTION public.set_beta_synthetic_profile_interaction(profile_id_value uuid, interaction_type_value text, enabled_value boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  current_user_id uuid := auth.uid();
  clean_interaction text := lower(trim(coalesce(interaction_type_value, '')));
  interaction_count integer;
begin
  if current_user_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  perform public.require_real_active_profile(current_user_id, 'Profile interaction user');

  if not public.is_visible_beta_synthetic_profile(profile_id_value) then
    -- Removing an own safety choice must not depend on public availability.
    if enabled_value = false and clean_interaction in ('hide', 'block') then
      delete from public.beta_synthetic_profile_interactions interaction
      where interaction.profile_id = profile_id_value
        and interaction.user_id = current_user_id
        and interaction.interaction_type = clean_interaction;
      return jsonb_build_object(
        'profileId', profile_id_value::text,
        'interactionType', clean_interaction,
        'enabled', false,
        'count', 0
      );
    end if;
    raise exception 'AI test profile is not available.' using errcode = '22023';
  end if;

  if clean_interaction not in ('follow', 'save', 'hide', 'block', 'photo_request', 'pass', 'like', 'superlike') then
    raise exception 'Unsupported profile interaction.' using errcode = '22023';
  end if;

  if clean_interaction in ('pass', 'like', 'superlike') and coalesce(enabled_value, false) then
    delete from public.beta_synthetic_profile_interactions interaction
    where interaction.profile_id = profile_id_value
      and interaction.user_id = current_user_id
      and interaction.interaction_type in ('pass', 'like', 'superlike');
  end if;

  if coalesce(enabled_value, false) then
    insert into public.beta_synthetic_profile_interactions (
      profile_id, user_id, interaction_type, updated_at
    ) values (
      profile_id_value, current_user_id, clean_interaction, now()
    )
    on conflict (profile_id, user_id, interaction_type) do update
    set updated_at = now();
  else
    delete from public.beta_synthetic_profile_interactions interaction
    where interaction.profile_id = profile_id_value
      and interaction.user_id = current_user_id
      and interaction.interaction_type = clean_interaction;
  end if;

  select count(*)::integer
  into interaction_count
  from public.beta_synthetic_profile_interactions interaction
  where interaction.profile_id = profile_id_value
    and interaction.interaction_type = clean_interaction;

  return jsonb_build_object(
    'profileId', profile_id_value::text,
    'interactionType', clean_interaction,
    'enabled', coalesce(enabled_value, false),
    'count', interaction_count
  );
end;
$function$;

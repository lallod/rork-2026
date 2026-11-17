-- Enforce own AI blocks for new profile contact intent and service contact requests.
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

  -- Blocks stop new contact intent, but never prevent removing an own choice.
  if coalesce(enabled_value, false)
    and clean_interaction in ('follow', 'like', 'superlike', 'photo_request')
    and exists (
      select 1 from public.beta_synthetic_profile_interactions own_block
      where own_block.user_id = current_user_id
        and own_block.profile_id = profile_id_value
        and own_block.interaction_type = 'block'
    ) then
    raise exception 'AI test profile is not available.' using errcode = '42501';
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

CREATE OR REPLACE FUNCTION public.create_beta_synthetic_service_contact(service_activity_id_value uuid, service_name_value text DEFAULT NULL::text, message_value text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  current_user_id uuid := auth.uid();
  clean_service_name text := nullif(trim(coalesce(service_name_value, '')), '');
  clean_message text := nullif(trim(coalesce(message_value, '')), '');
  created_contact public.beta_synthetic_service_contacts;
begin
  if current_user_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  perform public.require_real_active_profile(current_user_id, 'Service requester');
  if not public.is_visible_beta_synthetic_activity(service_activity_id_value, array['service']) then
    raise exception 'AI test service is not available.' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.beta_synthetic_activities service_activity
    join public.beta_synthetic_profile_interactions own_block
      on own_block.profile_id = service_activity.actor_profile_id
      and own_block.user_id = current_user_id
      and own_block.interaction_type = 'block'
    where service_activity.id = service_activity_id_value
  ) then
    raise exception 'AI test service is not available.' using errcode = '42501';
  end if;

  if clean_service_name is null and clean_message is null then
    raise exception 'Choose a service or write a message.' using errcode = '22023';
  end if;

  insert into public.beta_synthetic_service_contacts (
    service_activity_id, requester_id, service_name, message
  ) values (
    service_activity_id_value, current_user_id, clean_service_name, clean_message
  )
  returning * into created_contact;

  return jsonb_build_object(
    'id', created_contact.id::text,
    'serviceId', 'ai:' || created_contact.service_activity_id::text,
    'status', created_contact.status,
    'createdAt', created_contact.created_at
  );
end;
$function$;

-- Generated from the observed pre-install staging definition. Do not run after unrelated changes.
begin;
CREATE OR REPLACE FUNCTION public.public_profile_culture(target_user_ids uuid[])
 RETURNS TABLE(user_id uuid, region kurdish_region, hometown text, dialect text, tribe text, traditional_dance text[], favorite_kurdish_food text[], favorite_kurdish_music text[], kurdish_values text[], kurdish_heroes text[], mother_tongue_level text, other_languages text[], diaspora_generation text, newroz_celebration text, connection_to_homeland text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select
    culture.user_id,
    culture.region,
    culture.hometown,
    culture.dialect,
    culture.tribe,
    culture.traditional_dance,
    array[]::text[] as favorite_kurdish_food,
    culture.favorite_kurdish_music,
    array[]::text[] as kurdish_values,
    culture.kurdish_heroes,
    culture.mother_tongue_level,
    culture.other_languages,
    culture.diaspora_generation,
    null::text as newroz_celebration,
    culture.connection_to_homeland
  from public.kurdish_culture_info culture
  where auth.uid() is not null
    and culture.user_id = any(coalesce(target_user_ids, array[]::uuid[]))
    and public.can_view_public_profile(culture.user_id);
$function$
;
drop function public.my_incoming_dating_likes(timestamptz,uuid);
commit;

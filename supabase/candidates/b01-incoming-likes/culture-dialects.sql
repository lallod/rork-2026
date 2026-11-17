-- Local B01 candidate. Preserve the existing public projection and access rules.
create or replace function public.public_profile_culture(target_user_ids uuid[])
returns table(
  user_id uuid,
  region public.kurdish_region,
  hometown text,
  dialect text,
  tribe text,
  traditional_dance text[],
  favorite_kurdish_food text[],
  favorite_kurdish_music text[],
  kurdish_values text[],
  kurdish_heroes text[],
  mother_tongue_level text,
  other_languages text[],
  diaspora_generation text,
  newroz_celebration text,
  connection_to_homeland text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    culture.user_id,
    culture.region,
    culture.hometown,
    coalesce(nullif(array_to_string(culture.dialects, ', '), ''), culture.dialect) as dialect,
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
$$;

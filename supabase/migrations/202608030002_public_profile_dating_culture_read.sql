-- Restore the public profile fields used by dating cards after direct reads of
-- private profile tables were removed. Viewer preferences remain owner-only.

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
    culture.dialect,
    culture.tribe,
    culture.traditional_dance,
    culture.favorite_kurdish_food,
    culture.favorite_kurdish_music,
    culture.kurdish_values,
    culture.kurdish_heroes,
    culture.mother_tongue_level,
    culture.other_languages,
    culture.diaspora_generation,
    culture.newroz_celebration,
    culture.connection_to_homeland
  from public.kurdish_culture_info culture
  where auth.uid() is not null
    and culture.user_id = any(coalesce(target_user_ids, array[]::uuid[]))
    and public.can_view_public_profile(culture.user_id);
$$;

create or replace function public.public_profile_dating(target_user_ids uuid[])
returns table(
  user_id uuid,
  relationship_intent text,
  looking_for text,
  relationship_status text,
  height_cm integer,
  height_label text,
  body_type text,
  smoking text,
  drinking text,
  religion text,
  religious_level text,
  wants_children text,
  family_oriented boolean,
  love_language text,
  dealbreakers text[],
  ideal_date text,
  green_flags text[]
)
language sql
stable
security definer
set search_path = public
as $$
  select
    dating.user_id,
    dating.relationship_intent,
    dating.looking_for,
    dating.relationship_status,
    dating.height_cm,
    dating.height_label,
    dating.body_type,
    dating.smoking,
    dating.drinking,
    dating.religion,
    dating.religious_level,
    dating.wants_children,
    dating.family_oriented,
    dating.love_language,
    dating.dealbreakers,
    dating.ideal_date,
    dating.green_flags
  from public.dating_preferences dating
  where auth.uid() is not null
    and dating.user_id = any(coalesce(target_user_ids, array[]::uuid[]))
    and public.can_view_public_profile(dating.user_id);
$$;

revoke all on function public.public_profile_culture(uuid[]) from public, anon;
revoke all on function public.public_profile_dating(uuid[]) from public, anon;
grant execute on function public.public_profile_culture(uuid[]) to authenticated;
grant execute on function public.public_profile_dating(uuid[]) to authenticated;

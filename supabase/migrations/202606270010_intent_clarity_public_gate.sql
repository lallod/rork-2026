-- Intent clarity: a public dating profile must have explicit saved dating intent.
-- Defaults in frontend are not enough; the database must contain the user's
-- relationship intent row before the profile can appear publicly.

create or replace function public.profile_meets_minimum_completion(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.user_id = target_user_id
      and p.status = 'active'
      and p.profile_completed_at is not null
      and p.deleted_at is null
      and char_length(trim(coalesce(p.display_name, ''))) >= 2
      and p.birthday is not null
      and p.birthday <= (current_date - interval '18 years')
      and char_length(trim(coalesce(p.gender, ''))) >= 1
      and char_length(trim(coalesce(p.bio, ''))) >= 12
      and char_length(trim(coalesce(p.about, ''))) >= 24
      and coalesce(array_length(p.interests, 1), 0) >= 3
      and exists (
        select 1
        from public.dating_preferences dp
        where dp.user_id = p.user_id
          and dp.looking_for in ('serious', 'marriage', 'friendship', 'casual', 'open')
          and dp.relationship_status in ('single', 'divorced', 'widowed')
      )
      and public.has_resolved_public_location(p.user_id)
      and public.has_approved_primary_profile_photo(p.user_id)
  );
$$;

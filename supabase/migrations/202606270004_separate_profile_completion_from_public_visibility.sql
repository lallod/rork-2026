-- Keep profile completion separate from public dating visibility.
-- A hidden/private profile can still be complete, but it must not be publicly discoverable.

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
      and public.has_resolved_public_location(p.user_id)
      and public.has_approved_primary_profile_photo(p.user_id)
  );
$$;

create or replace function public.is_public_dating_profile(target_user_id uuid)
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
      and p.profile_visibility = 'everyone'
      and public.profile_meets_minimum_completion(p.user_id)
  );
$$;

create or replace function public.is_active_profile(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_public_dating_profile(target_user_id);
$$;

-- Give the admin dashboard aggregate human-launch counts without exposing the
-- private profiles table to authenticated clients.

create or replace function public.admin_human_launch_profile_summary()
returns table (
  launch_ready_profiles bigint,
  launch_ready_profiles_with_approved_photo bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.role() <> 'service_role' and not public.is_admin() then
    raise exception 'Admin access required' using errcode = '42501';
  end if;

  return query
  with launch_profiles as (
    select profile.user_id
    from public.profiles profile
    where profile.role = 'member'
      and profile.status = 'active'
      and profile.deleted_at is null
      and profile.profile_completed_at is not null
      and coalesce(profile.completion_score, 0) >= 70
      and coalesce(profile.is_synthetic_user, false) = false
      and coalesce(profile.is_internal_test_account, false) = false
  )
  select
    (select count(*) from launch_profiles)::bigint,
    (
      select count(distinct launch.user_id)
      from launch_profiles launch
      join public.profile_photos photo on photo.user_id = launch.user_id
      where photo.status = 'approved' and photo.deleted_at is null
    )::bigint;
end;
$$;

revoke all on function public.admin_human_launch_profile_summary() from public, anon;
grant execute on function public.admin_human_launch_profile_summary() to authenticated, service_role;

comment on function public.admin_human_launch_profile_summary()
is 'Admin-only aggregate counts for human launch-ready profiles and approved profile-photo coverage.';

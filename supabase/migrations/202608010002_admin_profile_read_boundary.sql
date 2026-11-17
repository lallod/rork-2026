-- Keep private profile fields unavailable to ordinary clients while allowing
-- active real admins to read profile records required by the admin dashboard.

create or replace function public.admin_profiles(
  target_user_id uuid default null,
  row_limit integer default 100
)
returns setof public.profiles
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;

  return query
  select p.*
  from public.profiles p
  where target_user_id is null or p.user_id = target_user_id
  order by p.created_at desc
  limit greatest(1, least(coalesce(row_limit, 100), 1000));
end;
$$;

revoke all on function public.admin_profiles(uuid, integer) from public, anon;
grant execute on function public.admin_profiles(uuid, integer) to authenticated, service_role;

-- Preserve private profile-column grants while exposing push delivery health only
-- through an explicit active-admin boundary.

create or replace function public.admin_push_delivery_health_rows(row_limit integer default 100)
returns setof public.admin_push_delivery_health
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
  select health.*
  from public.admin_push_delivery_health health
  order by health.updated_at desc
  limit greatest(1, least(coalesce(row_limit, 100), 500));
end;
$$;

revoke all on function public.admin_push_delivery_health_rows(integer) from public, anon;
grant execute on function public.admin_push_delivery_health_rows(integer) to authenticated, service_role;

revoke select on public.admin_push_delivery_health from authenticated;

comment on function public.admin_push_delivery_health_rows(integer) is
  'Returns private push-delivery health and member identity fields only to active real admins.';

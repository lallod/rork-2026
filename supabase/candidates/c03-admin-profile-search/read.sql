-- C03: read-only search with the existing active-real-admin authorization gate.
begin;
create function public.admin_search_profiles(
  search_term text default null,
  status_filter text default null,
  role_filter text default null,
  row_offset integer default 0,
  row_limit integer default 50
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog
set statement_timeout = '10s'
as $$
declare
  term text := lower(btrim(coalesce(search_term, '')));
  result jsonb;
begin
  if not public.is_admin() then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;
  if length(term) > 80 or coalesce(row_offset, 0) < 0
    or coalesce(row_limit, 50) not between 1 and 100
    or (status_filter is not null and status_filter not in ('incomplete', 'active', 'hidden', 'suspended', 'deleted'))
    or (role_filter is not null and role_filter not in ('member', 'service_provider', 'event_organizer', 'admin', 'super_admin')) then
    raise exception 'Invalid profile search.' using errcode = '22023';
  end if;
  with filtered as materialized (
    select p.user_id, p.email, p.display_name, p.role, p.status, p.verification_status,
      p.completion_score, p.is_synthetic_user, p.is_internal_test_account,
      p.synthetic_source, p.synthetic_batch_id, p.created_at
    from public.profiles p
    where (status_filter is null or p.status::text = status_filter)
      and (role_filter is null or p.role::text = role_filter)
      and (length(term) < 2 or strpos(lower(coalesce(p.email, '')), term) > 0
        or strpos(lower(coalesce(p.display_name, '')), term) > 0 or p.user_id::text = term)
  ), page as (
    select * from filtered order by created_at desc, user_id
    offset coalesce(row_offset, 0) limit coalesce(row_limit, 50)
  )
  select jsonb_build_object('rows', coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at desc, p.user_id) from page p), '[]'::jsonb),
    'total', (select count(*) from filtered)) into result;
  return result;
end;
$$;
revoke all on function public.admin_search_profiles(text, text, text, integer, integer) from public, anon, service_role;
grant execute on function public.admin_search_profiles(text, text, text, integer, integer) to authenticated;
commit;

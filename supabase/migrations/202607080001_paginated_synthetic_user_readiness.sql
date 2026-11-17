create or replace function public.synthetic_user_readiness_search(
  search_term text default null,
  status_filter text default null,
  source_filter text default null,
  page_offset integer default 0,
  page_limit integer default 100
)
returns table (
  user_id uuid,
  email text,
  display_name text,
  role text,
  status public.profile_status,
  verification_status text,
  completion_score integer,
  is_synthetic_user boolean,
  synthetic_source text,
  synthetic_batch_id uuid,
  is_profile_complete boolean,
  can_appear_publicly boolean,
  missing_required text[],
  missing_recommended text[],
  created_at timestamptz,
  total_count bigint
)
language plpgsql
security definer
set search_path = public
as $$
declare
  normalized_search text := nullif(trim(search_term), '');
  safe_offset integer := greatest(coalesce(page_offset, 0), 0);
  safe_limit integer := least(greatest(coalesce(page_limit, 100), 1), 250);
begin
  if not public.is_admin() then
    raise exception 'Only admins can read synthetic user readiness';
  end if;

  return query
  with matched_profiles as (
    select p.*
    from public.profiles p
    where p.is_synthetic_user = true
      and p.deleted_at is null
      and (
        nullif(trim(status_filter), '') is null
        or p.status::text = trim(status_filter)
      )
      and (
        nullif(trim(source_filter), '') is null
        or p.synthetic_source = trim(source_filter)
      )
      and (
        normalized_search is null
        or p.email ilike '%' || normalized_search || '%'
        or p.display_name ilike '%' || normalized_search || '%'
        or p.user_id::text = normalized_search
        or p.synthetic_batch_id::text = normalized_search
      )
  ),
  ready_rows as (
    select
      p.user_id,
      p.email,
      p.display_name,
      p.role,
      p.status,
      p.verification_status,
      p.completion_score,
      p.is_synthetic_user,
      p.synthetic_source,
      p.synthetic_batch_id,
      r.is_profile_complete,
      r.can_appear_publicly,
      r.missing_required,
      r.missing_recommended,
      p.created_at,
      count(*) over() as total_count
    from matched_profiles p
    cross join lateral public.profile_completion_report(p.user_id) r
  )
  select *
  from ready_rows
  order by created_at desc
  offset safe_offset
  limit safe_limit;
end;
$$;

grant execute on function public.synthetic_user_readiness_search(text, text, text, integer, integer) to authenticated;

create index if not exists profiles_synthetic_status_created_idx
  on public.profiles(is_synthetic_user, status, created_at desc)
  where deleted_at is null;

create index if not exists profiles_synthetic_source_created_idx
  on public.profiles(is_synthetic_user, synthetic_source, created_at desc)
  where deleted_at is null;

create index if not exists profiles_synthetic_email_lookup_idx
  on public.profiles(is_synthetic_user, lower(email))
  where deleted_at is null and email is not null;

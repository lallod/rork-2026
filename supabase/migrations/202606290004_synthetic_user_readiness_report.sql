create or replace function public.synthetic_user_readiness_report()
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
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can read synthetic user readiness';
  end if;

  return query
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
    p.created_at
  from public.profiles p
  cross join lateral public.profile_completion_report(p.user_id) r
  where p.is_synthetic_user = true
    and p.deleted_at is null
  order by p.created_at desc;
end;
$$;

grant execute on function public.synthetic_user_readiness_report() to authenticated;

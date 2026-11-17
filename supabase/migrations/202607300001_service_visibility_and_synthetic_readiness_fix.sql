-- Remove recursive service visibility lookups and make synthetic readiness RPC types explicit.

create or replace function public.is_current_service_provider_owner(target_provider_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.service_providers sp
    where sp.id = target_provider_id
      and sp.owner_id = auth.uid()
      and sp.deleted_at is null
  );
$$;

create or replace function public.is_public_service_provider(target_provider_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.service_providers sp
    where sp.id = target_provider_id
      and sp.status = 'approved'
      and sp.deleted_at is null
      and public.is_real_active_profile(sp.owner_id)
      and exists (
        select 1
        from public.service_listings sl
        where sl.provider_id = sp.id
          and sl.status = 'active'
      )
  );
$$;

create or replace function public.is_current_service_owner(target_service_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.services s
    join public.service_providers sp on sp.id = s.provider_id
    where s.id = target_service_id
      and sp.owner_id = auth.uid()
      and sp.deleted_at is null
  );
$$;

create or replace function public.is_public_service(target_service_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.services s
    where s.id = target_service_id
      and s.status = 'approved'
      and s.deleted_at is null
      and public.is_public_service_provider(s.provider_id)
  );
$$;

revoke all on function public.is_current_service_provider_owner(uuid) from public;
revoke all on function public.is_public_service_provider(uuid) from public;
revoke all on function public.is_current_service_owner(uuid) from public;
revoke all on function public.is_public_service(uuid) from public;
grant execute on function public.is_current_service_provider_owner(uuid) to anon, authenticated, service_role;
grant execute on function public.is_public_service_provider(uuid) to anon, authenticated, service_role;
grant execute on function public.is_current_service_owner(uuid) to anon, authenticated, service_role;
grant execute on function public.is_public_service(uuid) to anon, authenticated, service_role;

drop policy if exists "service_providers_read_visible" on public.service_providers;
create policy "service_providers_read_visible" on public.service_providers
for select using (
  public.is_admin()
  or owner_id = (select auth.uid())
  or public.is_public_service_provider(id)
);

drop policy if exists "services_read_visible" on public.services;
create policy "services_read_visible" on public.services
for select using (
  public.is_admin()
  or public.is_current_service_provider_owner(provider_id)
  or (
    status = 'approved'
    and deleted_at is null
    and public.is_public_service_provider(provider_id)
  )
);

drop policy if exists "service_offerings_read_visible" on public.service_offerings;
create policy "service_offerings_read_visible" on public.service_offerings
for select using (
  public.is_admin()
  or public.is_current_service_provider_owner(provider_id)
  or (
    status = 'approved'
    and deleted_at is null
    and public.is_public_service_provider(provider_id)
  )
);

drop policy if exists "service_gallery_read_visible" on public.service_gallery;
create policy "service_gallery_read_visible" on public.service_gallery
for select using (
  public.is_admin()
  or public.is_current_service_owner(service_id)
  or public.is_public_service(service_id)
);

drop policy if exists "service_reviews_read_visible" on public.service_reviews;
create policy "service_reviews_read_visible" on public.service_reviews
for select using (
  public.is_admin()
  or reviewer_id = (select auth.uid())
  or (
    status = 'approved'
    and deleted_at is null
    and public.is_real_active_profile(reviewer_id)
    and public.is_public_service(service_id)
  )
);

drop policy if exists "service_listings_select_owner_or_admin" on public.service_listings;
drop policy if exists "service_listings_select_visible_or_owner_or_admin" on public.service_listings;
create policy "service_listings_select_visible_or_owner_or_admin" on public.service_listings
for select using (
  public.is_admin()
  or public.is_current_service_provider_owner(provider_id)
  or (
    status = 'active'
    and public.is_public_service_provider(provider_id)
  )
);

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
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can read synthetic user readiness';
  end if;

  return query
  select
    p.user_id::uuid,
    p.email::text,
    p.display_name::text,
    p.role::text,
    p.status::public.profile_status,
    p.verification_status::text,
    p.completion_score::integer,
    p.is_synthetic_user::boolean,
    p.synthetic_source::text,
    p.synthetic_batch_id::uuid,
    r.is_profile_complete::boolean,
    r.can_appear_publicly::boolean,
    r.missing_required::text[],
    r.missing_recommended::text[],
    p.created_at::timestamptz
  from public.profiles p
  cross join lateral public.profile_completion_report(p.user_id) r
  where p.is_synthetic_user = true
    and p.deleted_at is null
  order by p.created_at desc;
end;
$$;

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
set search_path = ''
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
  )
  select
    p.user_id::uuid,
    p.email::text,
    p.display_name::text,
    p.role::text,
    p.status::public.profile_status,
    p.verification_status::text,
    p.completion_score::integer,
    p.is_synthetic_user::boolean,
    p.synthetic_source::text,
    p.synthetic_batch_id::uuid,
    r.is_profile_complete::boolean,
    r.can_appear_publicly::boolean,
    r.missing_required::text[],
    r.missing_recommended::text[],
    p.created_at::timestamptz,
    count(*) over()::bigint
  from matched_profiles p
  cross join lateral public.profile_completion_report(p.user_id) r
  order by p.created_at desc
  offset safe_offset
  limit safe_limit;
end;
$$;

revoke all on function public.synthetic_user_readiness_report() from public;
revoke all on function public.synthetic_user_readiness_search(text, text, text, integer, integer) from public;
grant execute on function public.synthetic_user_readiness_report() to authenticated, service_role;
grant execute on function public.synthetic_user_readiness_search(text, text, text, integer, integer) to authenticated, service_role;

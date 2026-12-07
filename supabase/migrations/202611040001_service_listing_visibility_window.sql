-- Enforce scheduled visibility at read time, even before a cleanup job runs.
-- Missing legacy bounds stay open; no dates, statuses or payment rows are rewritten.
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
          and (sl.starts_at is null or sl.starts_at <= now())
          and (sl.expires_at is null or sl.expires_at > now())
      )
  );
$$;

alter policy "service_listings_select_visible_or_owner_or_admin" on public.service_listings
using (
  public.is_admin()
  or public.is_current_service_provider_owner(provider_id)
  or (
    status = 'active'
    and (starts_at is null or starts_at <= now())
    and (expires_at is null or expires_at > now())
    and public.is_public_service_provider(provider_id)
  )
);

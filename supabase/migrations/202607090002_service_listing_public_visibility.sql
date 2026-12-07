drop policy if exists "service_providers_read_visible" on public.service_providers;
create policy "service_providers_read_visible" on public.service_providers
for select using (
  public.is_admin()
  or owner_id = auth.uid()
  or (
    status = 'approved'
    and deleted_at is null
    and exists (
      select 1
      from public.service_listings sl
      where sl.provider_id = id
        and sl.status = 'active'
    )
  )
);

drop policy if exists "services_read_visible" on public.services;
create policy "services_read_visible" on public.services
for select using (
  public.is_admin()
  or exists (select 1 from public.service_providers sp where sp.id = provider_id and sp.owner_id = auth.uid())
  or (
    status = 'approved'
    and deleted_at is null
    and exists (
      select 1
      from public.service_listings sl
      where sl.provider_id = provider_id
        and sl.status = 'active'
    )
  )
);

drop policy if exists "service_offerings_read_visible" on public.service_offerings;
create policy "service_offerings_read_visible" on public.service_offerings
for select using (
  public.is_admin()
  or exists (select 1 from public.service_providers sp where sp.id = provider_id and sp.owner_id = auth.uid())
  or (
    status = 'approved'
    and deleted_at is null
    and exists (
      select 1
      from public.service_listings sl
      where sl.provider_id = provider_id
        and sl.status = 'active'
    )
  )
);

drop policy if exists "service_gallery_read_visible" on public.service_gallery;
create policy "service_gallery_read_visible" on public.service_gallery
for select using (
  public.is_admin()
  or exists (
    select 1
    from public.services s
    join public.service_providers sp on sp.id = s.provider_id
    where s.id = service_id
      and sp.owner_id = auth.uid()
  )
  or exists (
    select 1
    from public.services s
    join public.service_listings sl on sl.provider_id = s.provider_id
    where s.id = service_id
      and s.status = 'approved'
      and s.deleted_at is null
      and sl.status = 'active'
  )
);

drop policy if exists "service_reviews_read_visible" on public.service_reviews;
create policy "service_reviews_read_visible" on public.service_reviews
for select using (
  public.is_admin()
  or reviewer_id = auth.uid()
  or (
    status = 'approved'
    and deleted_at is null
    and exists (
      select 1
      from public.services s
      join public.service_listings sl on sl.provider_id = s.provider_id
      where s.id = service_id
        and s.status = 'approved'
        and s.deleted_at is null
        and sl.status = 'active'
    )
  )
);

drop policy if exists "service_listings_select_owner_or_admin" on public.service_listings;
drop policy if exists "service_listings_select_visible_or_owner_or_admin" on public.service_listings;
create policy "service_listings_select_visible_or_owner_or_admin" on public.service_listings
for select using (
  status = 'active'
  or public.is_admin()
  or exists (select 1 from public.service_providers sp where sp.id = provider_id and sp.owner_id = auth.uid())
);

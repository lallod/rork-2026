-- Public reads must use the same launch-ready real-profile boundary as app code.
-- Owner/admin access remains available for private management views.

drop policy if exists "service_providers_read_visible" on public.service_providers;
create policy "service_providers_read_visible" on public.service_providers
for select using (
  public.is_admin()
  or owner_id = (select auth.uid())
  or (
    status = 'approved'
    and deleted_at is null
    and public.is_real_active_profile(owner_id)
    and exists (
      select 1
      from public.service_listings sl
      where sl.provider_id = service_providers.id
        and sl.status = 'active'
    )
  )
);

drop policy if exists "services_read_visible" on public.services;
create policy "services_read_visible" on public.services
for select using (
  public.is_admin()
  or exists (
    select 1
    from public.service_providers sp
    where sp.id = services.provider_id
      and sp.owner_id = (select auth.uid())
  )
  or (
    status = 'approved'
    and deleted_at is null
    and exists (
      select 1
      from public.service_providers sp
      join public.service_listings sl on sl.provider_id = sp.id
      where sp.id = services.provider_id
        and sp.status = 'approved'
        and sp.deleted_at is null
        and public.is_real_active_profile(sp.owner_id)
        and sl.status = 'active'
    )
  )
);

drop policy if exists "service_offerings_read_visible" on public.service_offerings;
create policy "service_offerings_read_visible" on public.service_offerings
for select using (
  public.is_admin()
  or exists (
    select 1
    from public.service_providers sp
    where sp.id = service_offerings.provider_id
      and sp.owner_id = (select auth.uid())
  )
  or (
    status = 'approved'
    and deleted_at is null
    and exists (
      select 1
      from public.service_providers sp
      join public.service_listings sl on sl.provider_id = sp.id
      where sp.id = service_offerings.provider_id
        and sp.status = 'approved'
        and sp.deleted_at is null
        and public.is_real_active_profile(sp.owner_id)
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
    where s.id = service_gallery.service_id
      and sp.owner_id = (select auth.uid())
  )
  or exists (
    select 1
    from public.services s
    join public.service_providers sp on sp.id = s.provider_id
    join public.service_listings sl on sl.provider_id = sp.id
    where s.id = service_gallery.service_id
      and s.status = 'approved'
      and s.deleted_at is null
      and sp.status = 'approved'
      and sp.deleted_at is null
      and public.is_real_active_profile(sp.owner_id)
      and sl.status = 'active'
  )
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
    and exists (
      select 1
      from public.services s
      join public.service_providers sp on sp.id = s.provider_id
      join public.service_listings sl on sl.provider_id = sp.id
      where s.id = service_reviews.service_id
        and s.status = 'approved'
        and s.deleted_at is null
        and sp.status = 'approved'
        and sp.deleted_at is null
        and public.is_real_active_profile(sp.owner_id)
        and sl.status = 'active'
    )
  )
);

drop policy if exists "service_listings_select_owner_or_admin" on public.service_listings;
drop policy if exists "service_listings_select_visible_or_owner_or_admin" on public.service_listings;
create policy "service_listings_select_visible_or_owner_or_admin" on public.service_listings
for select using (
  public.is_admin()
  or exists (
    select 1
    from public.service_providers sp
    where sp.id = service_listings.provider_id
      and sp.owner_id = (select auth.uid())
  )
  or (
    status = 'active'
    and exists (
      select 1
      from public.service_providers sp
      where sp.id = service_listings.provider_id
        and sp.status = 'approved'
        and sp.deleted_at is null
        and public.is_real_active_profile(sp.owner_id)
    )
  )
);

drop policy if exists "events_read_visible" on public.events;
create policy "events_read_visible" on public.events
for select using (
  public.is_admin()
  or organizer_id = (select auth.uid())
  or (
    status = 'approved'
    and deleted_at is null
    and public.is_real_active_profile(organizer_id)
  )
);

drop policy if exists "questions_read_visible" on public.questions;
create policy "questions_read_visible" on public.questions
for select using (
  public.is_admin()
  or author_id = (select auth.uid())
  or (
    status = 'approved'
    and deleted_at is null
    and public.is_real_active_profile(author_id)
  )
);

drop policy if exists "answers_read_visible" on public.answers;
create policy "answers_read_visible" on public.answers
for select using (
  public.is_admin()
  or author_id = (select auth.uid())
  or (
    status = 'approved'
    and deleted_at is null
    and public.is_real_active_profile(author_id)
    and exists (
      select 1
      from public.questions q
      where q.id = answers.question_id
        and q.status = 'approved'
        and q.deleted_at is null
        and public.is_real_active_profile(q.author_id)
    )
  )
);

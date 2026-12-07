-- Keep private content owner/admin-only, without widening existing read grants.
-- Reporting remains available for known targets after blocking or expiry.
create policy posts_audience_read_guard on public.posts
as restrictive for select to anon, authenticated
using (
  author_id = (select auth.uid())
  or public.is_admin()
  or visibility = 'public'
);

create policy events_audience_read_guard on public.events
as restrictive for select to anon, authenticated
using (
  organizer_id = (select auth.uid())
  or public.is_admin()
  or (
    visibility = 'public'
    and not public.has_block_between((select auth.uid()), organizer_id)
  )
);

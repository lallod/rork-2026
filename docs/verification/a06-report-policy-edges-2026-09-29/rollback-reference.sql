-- Reference only: removes this package's two read restrictions.
-- This restores the previous vulnerable behavior; do not execute automatically.
drop policy if exists events_audience_read_guard on public.events;
drop policy if exists posts_audience_read_guard on public.posts;

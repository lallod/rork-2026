-- Enforce blocking at the database boundary, not only in frontend filters.

create or replace function public.can_view_public_profile(target_user_id uuid, viewer_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_public_dating_profile(target_user_id)
    and (
      viewer_user_id is null
      or target_user_id = viewer_user_id
      or not public.has_block_between(viewer_user_id, target_user_id)
    );
$$;

drop policy if exists "profiles_select_visible" on public.profiles;
create policy "profiles_select_visible" on public.profiles
for select using (
  user_id = auth.uid()
  or public.is_admin()
  or public.can_view_public_profile(user_id)
);

drop policy if exists "own_or_admin_select_user_locations" on public.user_locations;
create policy "own_or_admin_select_user_locations" on public.user_locations
for select using (
  user_id = auth.uid()
  or public.is_admin()
  or public.can_view_public_profile(user_id)
);

drop policy if exists "media_select_visible" on public.media_assets;
create policy "media_select_visible" on public.media_assets
for select using (
  owner_id = auth.uid()
  or public.is_admin()
  or (
    status = 'approved'
    and deleted_at is null
    and public.can_view_public_profile(owner_id)
  )
);

drop policy if exists "profile_photos_select_visible" on public.profile_photos;
create policy "profile_photos_select_visible" on public.profile_photos
for select using (
  user_id = auth.uid()
  or public.is_admin()
  or (
    status = 'approved'
    and deleted_at is null
    and public.can_view_public_profile(user_id)
  )
);

drop policy if exists "comments_select_visible" on public.post_comments;
create policy "comments_select_visible" on public.post_comments
for select using (
  public.is_admin()
  or (
    status = 'approved'
    and deleted_at is null
    and public.can_view_public_profile(author_id)
  )
);

drop policy if exists "stories_select_visible" on public.stories;
create policy "stories_select_visible" on public.stories
for select using (
  public.is_admin()
  or (
    status = 'approved'
    and deleted_at is null
    and expires_at > now()
    and public.can_view_public_profile(author_id)
  )
);

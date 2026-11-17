-- Keep privacy and safety edge rows attached to available profiles and visible posts.

create or replace function public.cleanup_privacy_edges_for_unavailable_profile(profile_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_unavailable_public_profile(profile_user_id) then
    return;
  end if;

  update public.blocks
  set deleted_at = coalesce(deleted_at, now())
  where deleted_at is null
    and (blocker_id = profile_user_id or blocked_id = profile_user_id);

  update public.profile_hides
  set deleted_at = coalesce(deleted_at, now())
  where deleted_at is null
    and (viewer_id = profile_user_id or hidden_user_id = profile_user_id);

  update public.post_hides ph
  set deleted_at = coalesce(ph.deleted_at, now())
  where ph.deleted_at is null
    and (
      ph.user_id = profile_user_id
      or exists (
        select 1
        from public.posts p
        where p.id = ph.post_id
          and p.author_id = profile_user_id
      )
    );
end;
$$;

create or replace function public.cleanup_orphan_privacy_edges()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.blocks
  set deleted_at = coalesce(deleted_at, now())
  where deleted_at is null
    and (
      not public.is_real_active_profile(blocker_id)
      or not public.is_real_active_profile(blocked_id)
    );

  update public.profile_hides
  set deleted_at = coalesce(deleted_at, now())
  where deleted_at is null
    and (
      not public.is_real_active_profile(viewer_id)
      or not public.is_real_active_profile(hidden_user_id)
    );

  update public.post_hides ph
  set deleted_at = coalesce(ph.deleted_at, now())
  where ph.deleted_at is null
    and (
      not public.is_real_active_profile(ph.user_id)
      or not public.is_visible_moderation_target('post', ph.post_id)
    );
end;
$$;

create or replace function public.cleanup_profile_privacy_edges_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.cleanup_privacy_edges_for_unavailable_profile(new.user_id);
  perform public.cleanup_orphan_privacy_edges();
  return new;
end;
$$;

drop trigger if exists profiles_privacy_edges_cleanup on public.profiles;
create trigger profiles_privacy_edges_cleanup
after update of status, deleted_at, is_synthetic_user on public.profiles
for each row
when (
  new.deleted_at is not null
  or new.status in ('deleted', 'hidden')
  or coalesce(new.is_synthetic_user, false) = true
)
execute function public.cleanup_profile_privacy_edges_trigger();

create or replace function public.guard_block_visible_profiles()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null then
    return new;
  end if;

  perform public.require_real_active_profile(new.blocker_id, 'Block owner');
  perform public.require_real_active_profile(new.blocked_id, 'Blocked profile');

  if new.blocker_id = new.blocked_id then
    raise exception 'A profile cannot block itself.';
  end if;

  return new;
end;
$$;

drop trigger if exists blocks_visible_profiles_guard on public.blocks;
create trigger blocks_visible_profiles_guard
before insert or update of blocker_id, blocked_id, deleted_at on public.blocks
for each row
execute function public.guard_block_visible_profiles();

create or replace function public.guard_profile_hide_visible_profiles()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null then
    return new;
  end if;

  perform public.require_real_active_profile(new.viewer_id, 'Profile hide viewer');
  perform public.require_real_active_profile(new.hidden_user_id, 'Hidden profile');

  if new.viewer_id = new.hidden_user_id then
    raise exception 'A profile cannot hide itself.';
  end if;

  return new;
end;
$$;

drop trigger if exists profile_hides_visible_profiles_guard on public.profile_hides;
create trigger profile_hides_visible_profiles_guard
before insert or update of viewer_id, hidden_user_id, deleted_at on public.profile_hides
for each row
execute function public.guard_profile_hide_visible_profiles();

create or replace function public.guard_post_hide_visible_target()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null then
    return new;
  end if;

  perform public.require_real_active_profile(new.user_id, 'Post hide user');

  if not public.is_visible_moderation_target('post', new.post_id) then
    raise exception 'Post hide target is not visible.';
  end if;

  return new;
end;
$$;

drop trigger if exists post_hides_visible_target_guard on public.post_hides;
create trigger post_hides_visible_target_guard
before insert or update of post_id, user_id, deleted_at on public.post_hides
for each row
execute function public.guard_post_hide_visible_target();

do $$
declare
  unavailable_profile_id uuid;
begin
  for unavailable_profile_id in
    select user_id
    from public.profiles
    where deleted_at is not null
      or status in ('deleted', 'hidden')
      or coalesce(is_synthetic_user, false) = true
  loop
    perform public.cleanup_privacy_edges_for_unavailable_profile(unavailable_profile_id);
  end loop;

  perform public.cleanup_orphan_privacy_edges();
end $$;

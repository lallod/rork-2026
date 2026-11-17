-- Reporting a known target and reacting to currently available content are distinct permissions.
-- Keep own-reaction deletion available after a target becomes unavailable.
create or replace function public.guard_post_reaction_visible_target()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.require_real_active_profile(new.user_id, 'Post reaction user');
  if not exists (
    select 1 from public.posts p
    where p.id = new.post_id and p.deleted_at is null and p.status = 'approved'
      and public.is_real_active_profile(p.author_id)
      and (p.visibility = 'public' or p.author_id = new.user_id)
      and not public.has_block_between(new.user_id, p.author_id)
  ) then
    raise exception 'Post reaction target is not visible.';
  end if;
  return new;
end;
$$;

create or replace function public.guard_post_comment_reaction_visible_target()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.require_real_active_profile(new.user_id, 'Post comment reaction user');
  if not exists (
    select 1 from public.post_comments c join public.posts p on p.id = c.post_id
    where c.id = new.comment_id and c.deleted_at is null and c.status = 'approved'
      and p.deleted_at is null and p.status = 'approved'
      and public.is_real_active_profile(c.author_id) and public.is_real_active_profile(p.author_id)
      and (c.author_id = new.user_id or public.can_view_public_profile(c.author_id, new.user_id))
      and (p.visibility = 'public' or p.author_id = new.user_id)
      and not public.has_block_between(new.user_id, c.author_id)
      and not public.has_block_between(new.user_id, p.author_id)
  ) then
    raise exception 'Post comment reaction target is not visible.';
  end if;
  return new;
end;
$$;

create or replace function public.guard_story_reaction_visible_target()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.require_real_active_profile(new.user_id, 'Story reaction user');
  if not exists (
    select 1 from public.stories s
    where s.id = new.story_id and s.deleted_at is null and s.status = 'approved'
      and s.expires_at > now() and public.is_real_active_profile(s.author_id)
      and (s.author_id = new.user_id or public.can_view_public_profile(s.author_id, new.user_id))
      and not public.has_block_between(new.user_id, s.author_id)
  ) then
    raise exception 'Story reaction target is not visible.';
  end if;
  return new;
end;
$$;

create or replace function public.guard_answer_reaction_visible_target()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.require_real_active_profile(new.user_id, 'Answer reaction user');
  if not exists (
    select 1 from public.answers a join public.questions q on q.id = a.question_id
    where a.id = new.answer_id and a.deleted_at is null and a.status = 'approved'
      and q.deleted_at is null and q.status = 'approved'
      and public.is_real_active_profile(a.author_id) and public.is_real_active_profile(q.author_id)
      and not public.has_block_between(new.user_id, a.author_id)
      and not public.has_block_between(new.user_id, q.author_id)
  ) then
    raise exception 'Answer reaction target is not visible.';
  end if;
  return new;
end;
$$;

drop trigger if exists post_reactions_visible_target_guard on public.post_reactions;
create trigger post_reactions_visible_target_guard
before insert or update on public.post_reactions
for each row execute function public.guard_post_reaction_visible_target();

drop trigger if exists post_comment_reactions_visible_target_guard on public.post_comment_reactions;
create trigger post_comment_reactions_visible_target_guard
before insert or update on public.post_comment_reactions
for each row execute function public.guard_post_comment_reaction_visible_target();

drop trigger if exists story_reactions_visible_target_guard on public.story_reactions;
create trigger story_reactions_visible_target_guard
before insert or update on public.story_reactions
for each row execute function public.guard_story_reaction_visible_target();

drop trigger if exists answer_reactions_visible_target_guard on public.answer_reactions;
create trigger answer_reactions_visible_target_guard
before insert or update on public.answer_reactions
for each row execute function public.guard_answer_reaction_visible_target();

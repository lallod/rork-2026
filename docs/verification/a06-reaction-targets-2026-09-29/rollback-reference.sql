-- Reference only. Not executed. Restore four prior guards/triggers under a separately approved rollback.
CREATE OR REPLACE FUNCTION public.guard_answer_reaction_visible_target()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform public.require_real_active_profile(new.user_id, 'Answer reaction user');

  if not public.is_visible_moderation_target('answer', new.answer_id) then
    raise exception 'Answer reaction target is not visible.';
  end if;

  return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.guard_post_comment_reaction_visible_target()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform public.require_real_active_profile(new.user_id, 'Post comment reaction user');

  if not public.is_visible_moderation_target('post_comment', new.comment_id) then
    raise exception 'Post comment reaction target is not visible.';
  end if;

  return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.guard_post_reaction_visible_target()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform public.require_real_active_profile(new.user_id, 'Post reaction user');

  if not public.is_visible_moderation_target('post', new.post_id) then
    raise exception 'Post reaction target is not visible.';
  end if;

  return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.guard_story_reaction_visible_target()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform public.require_real_active_profile(new.user_id, 'Story reaction user');

  if not public.is_visible_moderation_target('story', new.story_id) then
    raise exception 'Story reaction target is not visible.';
  end if;

  return new;
end;
$function$
;
drop trigger if exists answer_reactions_visible_target_guard on public.answer_reactions;
CREATE TRIGGER answer_reactions_visible_target_guard BEFORE INSERT OR UPDATE OF answer_id, user_id ON public.answer_reactions FOR EACH ROW EXECUTE FUNCTION guard_answer_reaction_visible_target();
drop trigger if exists post_comment_reactions_visible_target_guard on public.post_comment_reactions;
CREATE TRIGGER post_comment_reactions_visible_target_guard BEFORE INSERT OR UPDATE OF comment_id, user_id ON public.post_comment_reactions FOR EACH ROW EXECUTE FUNCTION guard_post_comment_reaction_visible_target();
drop trigger if exists post_reactions_visible_target_guard on public.post_reactions;
CREATE TRIGGER post_reactions_visible_target_guard BEFORE INSERT OR UPDATE OF post_id, user_id ON public.post_reactions FOR EACH ROW EXECUTE FUNCTION guard_post_reaction_visible_target();
drop trigger if exists story_reactions_visible_target_guard on public.story_reactions;
CREATE TRIGGER story_reactions_visible_target_guard BEFORE INSERT OR UPDATE OF story_id, user_id ON public.story_reactions FOR EACH ROW EXECUTE FUNCTION guard_story_reaction_visible_target();

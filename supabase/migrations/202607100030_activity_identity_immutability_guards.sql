-- Activity rows may be updated for status/read/deleted_at, but their actor and target identity is immutable.

create or replace function public.guard_activity_identity_immutable()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  column_name text;
  old_row jsonb := to_jsonb(old);
  new_row jsonb := to_jsonb(new);
begin
  if auth.role() = 'service_role' or public.is_admin() then
    return new;
  end if;

  foreach column_name in array tg_argv loop
    if (new_row -> column_name) is distinct from (old_row -> column_name) then
      raise exception 'Activity identity fields cannot be changed.';
    end if;
  end loop;

  return new;
end;
$$;

drop trigger if exists post_reactions_identity_immutable_guard on public.post_reactions;
create trigger post_reactions_identity_immutable_guard
before update of post_id, user_id on public.post_reactions
for each row
execute function public.guard_activity_identity_immutable('post_id', 'user_id');

drop trigger if exists post_comment_reactions_identity_immutable_guard on public.post_comment_reactions;
create trigger post_comment_reactions_identity_immutable_guard
before update of comment_id, user_id on public.post_comment_reactions
for each row
execute function public.guard_activity_identity_immutable('comment_id', 'user_id');

drop trigger if exists story_reactions_identity_immutable_guard on public.story_reactions;
create trigger story_reactions_identity_immutable_guard
before update of story_id, user_id on public.story_reactions
for each row
execute function public.guard_activity_identity_immutable('story_id', 'user_id');

drop trigger if exists answer_reactions_identity_immutable_guard on public.answer_reactions;
create trigger answer_reactions_identity_immutable_guard
before update of answer_id, user_id on public.answer_reactions
for each row
execute function public.guard_activity_identity_immutable('answer_id', 'user_id');

drop trigger if exists story_views_identity_immutable_guard on public.story_views;
create trigger story_views_identity_immutable_guard
before update of story_id, viewer_id on public.story_views
for each row
execute function public.guard_activity_identity_immutable('story_id', 'viewer_id');

drop trigger if exists event_rsvps_identity_immutable_guard on public.event_rsvps;
create trigger event_rsvps_identity_immutable_guard
before update of event_id, user_id on public.event_rsvps
for each row
execute function public.guard_activity_identity_immutable('event_id', 'user_id');

drop trigger if exists saved_items_identity_immutable_guard on public.saved_items;
create trigger saved_items_identity_immutable_guard
before update of user_id, item_type, item_id on public.saved_items
for each row
execute function public.guard_activity_identity_immutable('user_id', 'item_type', 'item_id');

drop trigger if exists post_hides_identity_immutable_guard on public.post_hides;
create trigger post_hides_identity_immutable_guard
before update of user_id, post_id on public.post_hides
for each row
execute function public.guard_activity_identity_immutable('user_id', 'post_id');

drop trigger if exists profile_hides_identity_immutable_guard on public.profile_hides;
create trigger profile_hides_identity_immutable_guard
before update of viewer_id, hidden_user_id on public.profile_hides
for each row
execute function public.guard_activity_identity_immutable('viewer_id', 'hidden_user_id');

drop trigger if exists blocks_identity_immutable_guard on public.blocks;
create trigger blocks_identity_immutable_guard
before update of blocker_id, blocked_id on public.blocks
for each row
execute function public.guard_activity_identity_immutable('blocker_id', 'blocked_id');

drop trigger if exists message_read_receipts_identity_immutable_guard on public.message_read_receipts;
create trigger message_read_receipts_identity_immutable_guard
before update of message_id, user_id on public.message_read_receipts
for each row
execute function public.guard_activity_identity_immutable('message_id', 'user_id');

drop trigger if exists service_contacts_identity_immutable_guard on public.service_contacts;
create trigger service_contacts_identity_immutable_guard
before update of service_id, requester_id on public.service_contacts
for each row
execute function public.guard_activity_identity_immutable('service_id', 'requester_id');

drop trigger if exists service_reviews_identity_immutable_guard on public.service_reviews;
create trigger service_reviews_identity_immutable_guard
before update of service_id, reviewer_id on public.service_reviews
for each row
execute function public.guard_activity_identity_immutable('service_id', 'reviewer_id');

drop trigger if exists reports_identity_immutable_guard on public.reports;
create trigger reports_identity_immutable_guard
before update of reporter_id, target_type, target_id on public.reports
for each row
execute function public.guard_activity_identity_immutable('reporter_id', 'target_type', 'target_id');

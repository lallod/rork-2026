-- Extend immutable actor/target guarantees to core social and content activity.

drop trigger if exists profile_follows_identity_immutable_guard on public.profile_follows;
create trigger profile_follows_identity_immutable_guard
before update of follower_id, followed_id on public.profile_follows
for each row
execute function public.guard_activity_identity_immutable('follower_id', 'followed_id');

drop trigger if exists dating_actions_identity_immutable_guard on public.dating_actions;
create trigger dating_actions_identity_immutable_guard
before update of actor_id, target_id on public.dating_actions
for each row
execute function public.guard_activity_identity_immutable('actor_id', 'target_id');

drop trigger if exists post_comments_identity_immutable_guard on public.post_comments;
create trigger post_comments_identity_immutable_guard
before update of post_id, author_id on public.post_comments
for each row
execute function public.guard_activity_identity_immutable('post_id', 'author_id');

drop trigger if exists answers_identity_immutable_guard on public.answers;
create trigger answers_identity_immutable_guard
before update of question_id, author_id on public.answers
for each row
execute function public.guard_activity_identity_immutable('question_id', 'author_id');

drop trigger if exists messages_identity_immutable_guard on public.messages;
create trigger messages_identity_immutable_guard
before update of conversation_id, sender_id on public.messages
for each row
execute function public.guard_activity_identity_immutable('conversation_id', 'sender_id');

drop trigger if exists message_attachments_identity_immutable_guard on public.message_attachments;
create trigger message_attachments_identity_immutable_guard
before update of message_id, media_asset_id on public.message_attachments
for each row
execute function public.guard_activity_identity_immutable('message_id', 'media_asset_id');

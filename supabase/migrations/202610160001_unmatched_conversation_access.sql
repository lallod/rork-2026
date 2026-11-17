-- An ended dating match must not leave its conversation readable or writable.
-- Keep existing membership/block checks and all existing grants/admin policies.
create or replace function public.can_access_conversation(target_conversation_id uuid, viewer_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    viewer_user_id is not null
    and public.is_conversation_member(target_conversation_id, viewer_user_id)
    and not exists (
      select 1
      from public.conversation_members cm
      where cm.conversation_id = target_conversation_id
        and cm.user_id <> viewer_user_id
        and public.has_block_between(viewer_user_id, cm.user_id)
    )
    and exists (
      select 1
      from public.conversations conversation
      where conversation.id = target_conversation_id
        and conversation.deleted_at is null
        and (
          (
            conversation.match_id is not null
            and exists (
              select 1 from public.matches match_row
              where match_row.id = conversation.match_id
                and match_row.unmatched_at is null
                and viewer_user_id in (match_row.user_a_id, match_row.user_b_id)
            )
          )
          or (
            conversation.match_id is null
            and not exists (
              -- A request/service conversation may predate this pair's match.
              select 1 from public.matches ended_match
              join public.conversation_members peer
                on peer.conversation_id = conversation.id
                and peer.user_id <> viewer_user_id
              where ended_match.unmatched_at is not null
                and (
                  (ended_match.user_a_id = viewer_user_id and ended_match.user_b_id = peer.user_id)
                  or (ended_match.user_b_id = viewer_user_id and ended_match.user_a_id = peer.user_id)
                )
                and (select count(*) from public.conversation_members member_count
                  where member_count.conversation_id = conversation.id) = 2
            )
          )
        )
    );
$$;

notify pgrst, 'reload schema';

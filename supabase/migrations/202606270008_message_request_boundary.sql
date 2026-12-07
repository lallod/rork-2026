-- Message boundaries: block must stop existing conversations, and new requests
-- require complete/public-safe profiles.

create or replace function public.is_conversation_member(target_conversation_id uuid, target_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.conversation_members cm
    where cm.conversation_id = target_conversation_id
      and cm.user_id = target_user_id
  );
$$;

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
    );
$$;

create or replace function public.can_send_message_to_conversation(target_conversation_id uuid, sender_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    sender_user_id is not null
    and public.profile_meets_minimum_completion(sender_user_id)
    and public.can_access_conversation(target_conversation_id, sender_user_id);
$$;

create index if not exists conversation_members_user_conversation_idx
  on public.conversation_members(user_id, conversation_id);

create index if not exists message_requests_receiver_status_idx
  on public.message_requests(receiver_id, status, updated_at desc);

create index if not exists message_requests_sender_status_idx
  on public.message_requests(sender_id, status, updated_at desc);

drop policy if exists "matches_select_member" on public.matches;
create policy "matches_select_member" on public.matches
for select using (
  public.is_admin()
  or (
    (select auth.uid()) in (user_a_id, user_b_id)
    and not public.has_block_between(user_a_id, user_b_id)
  )
);

drop policy if exists "conversation_members_select_own" on public.conversation_members;
create policy "conversation_members_select_own" on public.conversation_members
for select using (
  public.is_admin()
  or public.can_access_conversation(conversation_id, (select auth.uid()))
);

drop policy if exists "conversations_select_member" on public.conversations;
create policy "conversations_select_member" on public.conversations
for select using (
  public.is_admin()
  or public.can_access_conversation(id, (select auth.uid()))
);

drop policy if exists "messages_select_member" on public.messages;
create policy "messages_select_member" on public.messages
for select using (
  public.is_admin()
  or (
    deleted_at is null
    and public.can_access_conversation(conversation_id, (select auth.uid()))
  )
);

drop policy if exists "messages_insert_member" on public.messages;
create policy "messages_insert_member" on public.messages
for insert with check (
  sender_id = (select auth.uid())
  and public.can_send_message_to_conversation(conversation_id, sender_id)
);

drop policy if exists "message_requests_manage_related" on public.message_requests;
drop policy if exists "message_requests_select_related" on public.message_requests;
create policy "message_requests_select_related" on public.message_requests
for select using (
  public.is_admin()
  or (
    (select auth.uid()) in (sender_id, receiver_id)
    and not public.has_block_between(sender_id, receiver_id)
  )
);

drop policy if exists "message_requests_insert_boundary" on public.message_requests;
create policy "message_requests_insert_boundary" on public.message_requests
for insert with check (
  sender_id = (select auth.uid())
  and sender_id <> receiver_id
  and status = 'pending'
  and not public.has_block_between(sender_id, receiver_id)
  and public.profile_meets_minimum_completion(sender_id)
  and public.can_view_public_profile(receiver_id, sender_id)
);

drop policy if exists "message_requests_update_related" on public.message_requests;
create policy "message_requests_update_related" on public.message_requests
for update using (
  public.is_admin()
  or (
    receiver_id = (select auth.uid())
    and status = 'pending'
    and not public.has_block_between(sender_id, receiver_id)
  )
) with check (
  public.is_admin()
  or (
    receiver_id = (select auth.uid())
    and status in ('accepted', 'declined')
    and not public.has_block_between(sender_id, receiver_id)
  )
);

drop policy if exists "message_read_receipts_related" on public.message_read_receipts;
create policy "message_read_receipts_related" on public.message_read_receipts
for all using (
  user_id = (select auth.uid())
  or public.is_admin()
  or exists (
    select 1
    from public.messages m
    where m.id = message_id
      and public.can_access_conversation(m.conversation_id, (select auth.uid()))
  )
) with check (
  user_id = (select auth.uid())
  or public.is_admin()
);

drop policy if exists "message_attachments_read_member" on public.message_attachments;
create policy "message_attachments_read_member" on public.message_attachments
for select using (
  public.is_admin()
  or exists (
    select 1
    from public.messages m
    where m.id = message_id
      and m.deleted_at is null
      and public.can_access_conversation(m.conversation_id, (select auth.uid()))
  )
);

drop policy if exists "message_attachments_manage_sender" on public.message_attachments;
create policy "message_attachments_manage_sender" on public.message_attachments
for all using (
  exists (
    select 1
    from public.messages m
    where m.id = message_id
      and m.sender_id = (select auth.uid())
      and public.can_send_message_to_conversation(m.conversation_id, m.sender_id)
  )
) with check (
  exists (
    select 1
    from public.messages m
    where m.id = message_id
      and m.sender_id = (select auth.uid())
      and public.can_send_message_to_conversation(m.conversation_id, m.sender_id)
  )
);

-- Keep message read state private while still supporting optional public read receipts.

drop policy if exists "message_read_receipts_related" on public.message_read_receipts;
drop policy if exists "message_read_receipts_private_or_visible" on public.message_read_receipts;

create policy "message_read_receipts_private_or_visible" on public.message_read_receipts
for select using (
  user_id = (select auth.uid())
  or public.is_admin()
  or (
    public.allows_read_receipts(user_id)
    and exists (
      select 1
      from public.messages m
      where m.id = message_id
        and public.can_access_conversation(m.conversation_id, (select auth.uid()))
    )
  )
);

drop policy if exists "message_read_receipts_manage_own" on public.message_read_receipts;

create policy "message_read_receipts_manage_own" on public.message_read_receipts
for insert with check (
  public.is_admin()
  or (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.messages m
      where m.id = message_id
        and m.sender_id <> (select auth.uid())
        and public.can_access_conversation(m.conversation_id, (select auth.uid()))
    )
  )
);

drop policy if exists "message_read_receipts_update_own" on public.message_read_receipts;

create policy "message_read_receipts_update_own" on public.message_read_receipts
for update using (
  user_id = (select auth.uid())
  or public.is_admin()
)
with check (
  user_id = (select auth.uid())
  or public.is_admin()
);

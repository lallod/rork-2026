-- Explicit privacy controls used by RLS and mobile settings.

alter table public.user_settings
  add column if not exists show_online_status boolean not null default true,
  add column if not exists show_read_receipts boolean not null default true,
  add column if not exists message_permission text not null default 'public_complete';

do $$
begin
  alter table public.user_settings
    add constraint user_settings_message_permission_check
    check (message_permission in ('public_complete', 'matches_only', 'nobody'));
exception when duplicate_object then null;
end $$;

create or replace function public.get_message_permission(target_user_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select us.message_permission from public.user_settings us where us.user_id = target_user_id),
    'public_complete'
  );
$$;

create or replace function public.allows_read_receipts(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select us.show_read_receipts from public.user_settings us where us.user_id = target_user_id),
    true
  );
$$;

create or replace function public.can_request_message(receiver_user_id uuid, sender_user_id uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    sender_user_id is not null
    and sender_user_id <> receiver_user_id
    and not public.has_block_between(sender_user_id, receiver_user_id)
    and public.profile_meets_minimum_completion(sender_user_id)
    and public.can_view_public_profile(receiver_user_id, sender_user_id)
    and public.get_message_permission(receiver_user_id) = 'public_complete';
$$;

drop policy if exists "message_requests_insert_boundary" on public.message_requests;
create policy "message_requests_insert_boundary" on public.message_requests
for insert with check (
  sender_id = (select auth.uid())
  and status = 'pending'
  and public.can_request_message(receiver_id, sender_id)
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
  (
    user_id = (select auth.uid())
    and public.allows_read_receipts(user_id)
  )
  or public.is_admin()
);

create index if not exists user_settings_message_permission_idx
  on public.user_settings(message_permission);

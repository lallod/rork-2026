create or replace function public.guard_message_attachment_visible_target()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null then
    return new;
  end if;

  if not public.is_visible_message_for_secondary_activity(new.message_id) then
    raise exception 'Message attachment target is not visible.';
  end if;

  if new.media_asset_id is not null and not exists (
    select 1
    from public.media_assets ma
    join public.messages m on m.id = new.message_id
    where ma.id = new.media_asset_id
      and ma.owner_id = m.sender_id
      and ma.deleted_at is null
      and public.is_real_active_profile(ma.owner_id)
  ) then
    raise exception 'Message attachment media asset must be owned by the message sender.';
  end if;

  return new;
end;
$$;

drop trigger if exists messages_client_identity_immutable_guard on public.messages;
create trigger messages_client_identity_immutable_guard
before update of client_message_id on public.messages
for each row
execute function public.guard_activity_identity_immutable('client_message_id');

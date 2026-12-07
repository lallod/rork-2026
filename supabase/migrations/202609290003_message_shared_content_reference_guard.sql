-- Share receipts stay immutable; cards resolve the original content for each viewer.
-- No existing messages or attachment permissions are rewritten.
create or replace function public.guard_message_shared_entity_visible()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' then
    if row(new.shared_entity_type,new.shared_entity_id,new.shared_entity_title,new.shared_entity_image,new.shared_entity_meta)
      is distinct from row(old.shared_entity_type,old.shared_entity_id,old.shared_entity_title,old.shared_entity_image,old.shared_entity_meta) then
      raise exception 'Shared content is not available.' using errcode='22023';
    end if;
    -- Soft deletion/read receipts must still work if the original share is now hidden.
    return new;
  end if;

  if new.shared_entity_image is not null or char_length(new.shared_entity_title)>300
    or coalesce(new.shared_entity_meta,'{}'::jsonb)<>'{}'::jsonb then
    raise exception 'Shared content is not available.' using errcode='22023';
  end if;
  if new.shared_entity_type is null and new.shared_entity_id is null then
    if new.shared_entity_title is not null then
      raise exception 'Shared content is not available.' using errcode='22023';
    end if;
    return new;
  end if;

  if auth.uid() is null or new.sender_id is distinct from auth.uid()
    or not public.is_real_active_profile(auth.uid())
    or public.resolve_beta_message_share(new.shared_entity_type,new.shared_entity_id) is null then
    raise exception 'Shared content is not available.' using errcode='22023';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_message_shared_entity_visible() from public,anon,authenticated;

drop trigger if exists messages_shared_entity_visible_guard on public.messages;
create trigger messages_shared_entity_visible_guard
before insert or update of shared_entity_type,shared_entity_id,shared_entity_title,shared_entity_image,shared_entity_meta,deleted_at
on public.messages for each row execute function public.guard_message_shared_entity_visible();

notify pgrst,'reload schema';

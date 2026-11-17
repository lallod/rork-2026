-- Keep live chat shared entities tied to visible production content.

create or replace function public.guard_message_shared_entity_visible()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null then
    return new;
  end if;

  if new.shared_entity_type is null and new.shared_entity_id is null then
    return new;
  end if;

  if new.shared_entity_type is null or new.shared_entity_id is null then
    raise exception 'Message shared entity requires both type and id.';
  end if;

  if new.shared_entity_type not in ('post', 'event', 'service', 'profile') then
    raise exception 'Unsupported message shared entity type.';
  end if;

  if not public.is_visible_moderation_target(new.shared_entity_type, new.shared_entity_id) then
    raise exception 'Message shared entity is not visible.';
  end if;

  return new;
end;
$$;

update public.messages m
set
  shared_entity_type = null,
  shared_entity_id = null,
  shared_entity_title = null,
  shared_entity_image = null,
  shared_entity_meta = '{}'::jsonb
where m.deleted_at is null
  and (
    (m.shared_entity_type is null and m.shared_entity_id is not null)
    or (m.shared_entity_type is not null and m.shared_entity_id is null)
    or m.shared_entity_type not in ('post', 'event', 'service', 'profile')
    or (
      m.shared_entity_type is not null
      and m.shared_entity_id is not null
      and not public.is_visible_moderation_target(m.shared_entity_type, m.shared_entity_id)
    )
  );

drop trigger if exists messages_shared_entity_visible_guard on public.messages;
create trigger messages_shared_entity_visible_guard
before insert or update of shared_entity_type, shared_entity_id, deleted_at on public.messages
for each row
execute function public.guard_message_shared_entity_visible();

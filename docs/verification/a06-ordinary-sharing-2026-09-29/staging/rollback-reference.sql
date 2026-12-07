-- Reference only. Separate approval and exact applied-state check required. No message rows rewritten.
begin;
set local lock_timeout='3s';
CREATE OR REPLACE FUNCTION public.guard_message_shared_entity_visible()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$
;
alter function public.guard_message_shared_entity_visible() owner to "postgres";
revoke all on function public.guard_message_shared_entity_visible() from public,anon,authenticated;
grant execute on function public.guard_message_shared_entity_visible() to "postgres";
grant execute on function public.guard_message_shared_entity_visible() to "service_role";
drop trigger messages_shared_entity_visible_guard on public.messages;
CREATE TRIGGER messages_shared_entity_visible_guard BEFORE INSERT OR UPDATE OF shared_entity_type, shared_entity_id, deleted_at ON public.messages FOR EACH ROW EXECUTE FUNCTION guard_message_shared_entity_visible();
delete from supabase_migrations.schema_migrations where version='202609290003';
notify pgrst,'reload schema';
commit;

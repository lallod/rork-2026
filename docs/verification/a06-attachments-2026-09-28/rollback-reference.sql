-- Reference only. Requires exact applied-state check and separate rollback approval.
begin;
drop policy if exists storage_message_reference_guard on storage.objects;
drop policy if exists media_private_attachment_read_guard on public.media_assets;
drop trigger if exists media_assets_private_storage_reference_guard on public.media_assets;
drop trigger if exists messages_private_media_reference_guard on public.messages;
drop trigger if exists message_attachments_visible_target_guard on public.message_attachments;
drop function if exists public.guard_private_media_storage_reference();
drop function if exists public.guard_message_media_reference();
CREATE OR REPLACE FUNCTION public.guard_message_attachment_visible_target()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$
;
CREATE TRIGGER message_attachments_visible_target_guard BEFORE INSERT OR UPDATE OF message_id, media_asset_id, deleted_at ON public.message_attachments FOR EACH ROW EXECUTE FUNCTION guard_message_attachment_visible_target();
delete from supabase_migrations.schema_migrations where version='202609280002';
notify pgrst, 'reload schema';
commit;

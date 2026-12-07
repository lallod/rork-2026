create or replace function public.guard_event_visible_organizer()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null or new.status in ('hidden', 'deleted', 'rejected') then
    return new;
  end if;

  perform public.require_real_active_profile(new.organizer_id, 'Event organizer');

  if new.cover_media_asset_id is not null and not exists (
    select 1
    from public.media_assets ma
    where ma.id = new.cover_media_asset_id
      and ma.owner_id = new.organizer_id
      and ma.deleted_at is null
      and public.is_real_active_profile(ma.owner_id)
  ) then
    raise exception 'Event cover media asset is not visible.';
  end if;

  return new;
end;
$$;

drop trigger if exists events_visible_organizer_guard on public.events;
create trigger events_visible_organizer_guard
before insert or update of organizer_id, cover_media_asset_id, status, deleted_at on public.events
for each row
execute function public.guard_event_visible_organizer();

-- Reject new saved items and pending reports that do not point to visible production targets.

create or replace function public.guard_saved_item_visible_target()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_real_active_profile(new.user_id) then
    raise exception 'Saved items require an active real profile.';
  end if;

  if not public.is_visible_saved_item(new.item_type, new.item_id) then
    raise exception 'Saved item target is not visible.';
  end if;

  return new;
end;
$$;

drop trigger if exists saved_items_visible_target_guard on public.saved_items;
create trigger saved_items_visible_target_guard
before insert or update of user_id, item_type, item_id on public.saved_items
for each row
execute function public.guard_saved_item_visible_target();

create or replace function public.guard_pending_report_visible_target()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'pending' and not public.is_real_active_profile(new.reporter_id) then
    raise exception 'Pending reports require an active real reporter.';
  end if;

  if new.status = 'pending' and not public.is_visible_moderation_target(new.target_type, new.target_id) then
    raise exception 'Pending report target is not visible.';
  end if;

  return new;
end;
$$;

drop trigger if exists reports_pending_visible_target_guard on public.reports;
create trigger reports_pending_visible_target_guard
before insert or update of reporter_id, target_type, target_id, status on public.reports
for each row
execute function public.guard_pending_report_visible_target();

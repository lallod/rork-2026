-- Active push devices must belong to real active profiles.
-- Disabling a token is always allowed; enabling/registering one requires a production-ready account.

create or replace function public.guard_push_device_active_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.disabled_at is not null then
    return new;
  end if;

  perform public.require_real_active_profile(new.user_id, 'Push device registration');
  return new;
end;
$$;

drop trigger if exists push_devices_active_profile_guard on public.push_devices;
create trigger push_devices_active_profile_guard
before insert or update of user_id, disabled_at on public.push_devices
for each row
execute function public.guard_push_device_active_profile();

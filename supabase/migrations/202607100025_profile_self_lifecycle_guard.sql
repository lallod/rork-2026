-- Keep profile lifecycle transitions server/admin controlled.
-- Users may complete their own available profile, but cannot revive or hide/delete/suspend it directly.

create or replace function public.guard_profile_self_lifecycle()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.role() = 'service_role' or public.is_admin() then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.deleted_at is not null
      or old.status in ('deleted', 'hidden', 'suspended')
      or coalesce(old.is_synthetic_user, false) = true then
      raise exception 'Unavailable profiles can only be changed by admins.';
    end if;

    if new.deleted_at is distinct from old.deleted_at then
      raise exception 'Account deletion must use the server-side delete account flow.';
    end if;
  end if;

  if new.status in ('deleted', 'hidden', 'suspended') then
    raise exception 'Profile status moderation is admin-controlled.';
  end if;

  if coalesce(new.is_synthetic_user, false) = true then
    raise exception 'Synthetic profiles are admin-controlled.';
  end if;

  return new;
end;
$$;

drop trigger if exists profiles_self_lifecycle_guard on public.profiles;
create trigger profiles_self_lifecycle_guard
before insert or update of status, deleted_at, is_synthetic_user on public.profiles
for each row
execute function public.guard_profile_self_lifecycle();

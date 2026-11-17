create or replace function public.guard_member_display_name_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.display_name is distinct from old.display_name
     and auth.role() <> 'service_role'
     and not public.is_admin() then
    raise exception 'Display name cannot be changed after registration.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_member_display_name_change() from public;

drop trigger if exists guard_member_display_name_change on public.profiles;
create trigger guard_member_display_name_change
before update of display_name on public.profiles
for each row
execute function public.guard_member_display_name_change();

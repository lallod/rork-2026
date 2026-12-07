-- Birthday determines public age and dating eligibility. Members may set or
-- correct it during onboarding, but only admins/service processes may change it
-- after the profile has become active.

create or replace function public.guard_member_birthday_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.birthday is distinct from old.birthday
     and (old.profile_completed_at is not null or old.status = 'active')
     and auth.role() <> 'service_role'
     and not public.is_admin() then
    raise exception 'Birthday cannot be changed after profile completion. Contact support for a correction.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_member_birthday_change() from public;

drop trigger if exists guard_member_birthday_change on public.profiles;
create trigger guard_member_birthday_change
before update of birthday on public.profiles
for each row
execute function public.guard_member_birthday_change();

comment on function public.guard_member_birthday_change() is
  'Locks a member birthday after onboarding while retaining admin and service-role correction access.';

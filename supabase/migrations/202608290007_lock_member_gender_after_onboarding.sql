-- Gender participates in dating discovery and matching. Members may choose it
-- during onboarding, but only admins/service processes may correct it once the
-- profile is active.

create or replace function public.guard_member_gender_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.gender is distinct from old.gender
     and (old.profile_completed_at is not null or old.status = 'active')
     and auth.role() <> 'service_role'
     and not public.is_admin() then
    raise exception 'Gender cannot be changed after profile completion. Contact support for a correction.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_member_gender_change() from public;

drop trigger if exists guard_member_gender_change on public.profiles;
create trigger guard_member_gender_change
before update of gender on public.profiles
for each row
execute function public.guard_member_gender_change();

comment on function public.guard_member_gender_change() is
  'Locks member gender after onboarding while retaining admin and service-role correction access.';

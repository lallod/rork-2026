-- Completion is also the identity-lock marker. Editing an incomplete draft must
-- not erase the fact that this member previously completed their profile.
create or replace function public.guard_member_identity_completion()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.role() = 'service_role' or public.is_admin() then
    return new;
  end if;

  if old.profile_completed_at is not null then
    new.profile_completed_at := old.profile_completed_at;
  elsif old.status = 'active' then
    -- Older active rows may not have a completion timestamp. Latch them now;
    -- do not invent an earlier completion date.
    new.profile_completed_at := transaction_timestamp();
  end if;

  return new;
end;
$$;

revoke all on function public.guard_member_identity_completion() from public, anon, authenticated, service_role;

create trigger profiles_identity_completion_guard
before update of status, profile_completed_at on public.profiles
for each row execute function public.guard_member_identity_completion();

comment on function public.guard_member_identity_completion() is
  'Preserves completed member identity locks across incomplete draft saves; trusted correction access is unchanged.';

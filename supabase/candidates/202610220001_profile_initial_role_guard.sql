-- Local candidate only. Existing UPDATE guards do not cover an absent profile.
-- Keep the ownership policy and authorized administrator/service behavior.
drop policy if exists profiles_initial_role_guard on public.profiles;
create policy profiles_initial_role_guard on public.profiles
as restrictive
for insert
to authenticated
with check (role = 'member'::public.user_role or public.is_admin());

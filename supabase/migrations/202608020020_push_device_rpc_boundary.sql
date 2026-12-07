-- Device tokens are server-managed credentials. Authenticated clients may read
-- their own rows but must register and disable tokens through the guarded RPCs.

drop policy if exists "push_devices_manage_own" on public.push_devices;
drop policy if exists "push_devices_select_own" on public.push_devices;
create policy "push_devices_select_own" on public.push_devices
for select using (user_id = auth.uid());

revoke insert, update, delete, truncate, references, trigger on public.push_devices from authenticated;
grant select on public.push_devices to authenticated;
grant all on public.push_devices to service_role;

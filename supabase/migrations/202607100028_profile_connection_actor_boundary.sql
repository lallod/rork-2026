-- Profile connection writes must be actor-bound.
-- A user can create a connection only as requester, and participants cannot be swapped on update.

create or replace function public.guard_profile_connection_participants_immutable()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.role() = 'service_role' or public.is_admin() then
    return new;
  end if;

  if new.requester_id is distinct from old.requester_id
    or new.receiver_id is distinct from old.receiver_id then
    raise exception 'Profile connection participants cannot be changed.';
  end if;

  return new;
end;
$$;

drop trigger if exists profile_connections_participants_immutable_guard on public.profile_connections;
create trigger profile_connections_participants_immutable_guard
before update of requester_id, receiver_id on public.profile_connections
for each row
execute function public.guard_profile_connection_participants_immutable();

drop policy if exists "profile_connections_related" on public.profile_connections;
drop policy if exists "profile_connections_select_related" on public.profile_connections;
drop policy if exists "profile_connections_insert_requester" on public.profile_connections;
drop policy if exists "profile_connections_update_related" on public.profile_connections;

create policy "profile_connections_select_related" on public.profile_connections
for select using (
  public.is_admin()
  or (select auth.uid()) in (requester_id, receiver_id)
);

create policy "profile_connections_insert_requester" on public.profile_connections
for insert with check (
  public.is_admin()
  or (
    requester_id = (select auth.uid())
    and requester_id <> receiver_id
    and status in ('pending', 'accepted')
    and deleted_at is null
  )
);

create policy "profile_connections_update_related" on public.profile_connections
for update using (
  public.is_admin()
  or (select auth.uid()) in (requester_id, receiver_id)
) with check (
  public.is_admin()
  or (select auth.uid()) in (requester_id, receiver_id)
);

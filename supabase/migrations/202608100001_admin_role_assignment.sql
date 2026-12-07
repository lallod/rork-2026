-- Secure, audited role assignment for the KurdLove admin dashboard.
-- Only an active real super admin may change roles or permission templates.

drop policy if exists "admin_role_permissions_admin_only" on public.admin_role_permissions;
drop policy if exists "admin_role_permissions_admin_read" on public.admin_role_permissions;
drop policy if exists "admin_role_permissions_super_admin_insert" on public.admin_role_permissions;
drop policy if exists "admin_role_permissions_super_admin_update" on public.admin_role_permissions;
drop policy if exists "admin_role_permissions_super_admin_delete" on public.admin_role_permissions;

create policy "admin_role_permissions_admin_read" on public.admin_role_permissions
for select using (public.is_admin());

create policy "admin_role_permissions_super_admin_insert" on public.admin_role_permissions
for insert with check (public.current_user_role() = 'super_admin'::public.user_role);

create policy "admin_role_permissions_super_admin_update" on public.admin_role_permissions
for update
using (public.current_user_role() = 'super_admin'::public.user_role)
with check (public.current_user_role() = 'super_admin'::public.user_role);

create policy "admin_role_permissions_super_admin_delete" on public.admin_role_permissions
for delete using (public.current_user_role() = 'super_admin'::public.user_role);

insert into public.admin_role_permissions (role_key, permission_key, active)
values
  ('admin', 'dashboard.read', true),
  ('admin', 'users.read', true),
  ('admin', 'moderation.manage', true),
  ('admin', 'verification.manage', true),
  ('admin', 'services.manage', true),
  ('admin', 'payments.read', true),
  ('admin', 'launch.read', true),
  ('admin', 'push.read', true),
  ('admin', 'audit.read', true),
  ('super_admin', 'dashboard.read', true),
  ('super_admin', 'users.read', true),
  ('super_admin', 'moderation.manage', true),
  ('super_admin', 'verification.manage', true),
  ('super_admin', 'services.manage', true),
  ('super_admin', 'payments.read', true),
  ('super_admin', 'launch.read', true),
  ('super_admin', 'push.read', true),
  ('super_admin', 'audit.read', true),
  ('super_admin', 'roles.manage', true),
  ('super_admin', 'release.manage', true),
  ('super_admin', 'master_data.manage', true),
  ('super_admin', 'feature_flags.manage', true),
  ('super_admin', 'operations.manage', true)
on conflict (role_key, permission_key)
do update set active = excluded.active;

create or replace function public.admin_assign_profile_role(
  target_user_id uuid,
  next_role public.user_role,
  change_reason text
)
returns table (
  user_id uuid,
  email text,
  display_name text,
  role public.user_role,
  status public.profile_status,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  actor_id uuid := auth.uid();
  target_profile public.profiles%rowtype;
  previous_role public.user_role;
  normalized_reason text := trim(coalesce(change_reason, ''));
  active_super_admin_count integer;
begin
  if actor_id is null or public.current_user_role() <> 'super_admin'::public.user_role then
    raise exception 'Only an active real super admin can assign roles.' using errcode = '42501';
  end if;

  if target_user_id is null or next_role is null then
    raise exception 'Target user and next role are required.' using errcode = '22023';
  end if;

  if char_length(normalized_reason) < 10 or char_length(normalized_reason) > 500 then
    raise exception 'Role change reason must contain 10 to 500 characters.' using errcode = '22023';
  end if;

  -- Serialize role changes so two sessions cannot remove the final super admin together.
  perform pg_advisory_xact_lock(20260810, 1);

  select p.*
  into target_profile
  from public.profiles p
  where p.user_id = target_user_id
  for update;

  if not found then
    raise exception 'Target profile was not found.' using errcode = 'P0002';
  end if;

  if target_profile.deleted_at is not null or target_profile.status = 'deleted'::public.profile_status then
    raise exception 'Deleted profiles cannot receive roles.' using errcode = '23514';
  end if;

  if coalesce(target_profile.is_synthetic_user, false) then
    raise exception 'Synthetic profiles cannot receive staff roles.' using errcode = '23514';
  end if;

  if next_role in ('admin'::public.user_role, 'super_admin'::public.user_role)
     and target_profile.status <> 'active'::public.profile_status then
    raise exception 'Staff roles require an active profile.' using errcode = '23514';
  end if;

  previous_role := target_profile.role;

  if previous_role = next_role then
    raise exception 'The selected profile already has this role.' using errcode = '22023';
  end if;

  if target_user_id = actor_id and next_role <> 'super_admin'::public.user_role then
    raise exception 'A super admin cannot remove their own super admin role.' using errcode = '23514';
  end if;

  if previous_role = 'super_admin'::public.user_role and next_role <> 'super_admin'::public.user_role then
    select count(*)::integer
    into active_super_admin_count
    from public.profiles p
    where p.role = 'super_admin'::public.user_role
      and p.status = 'active'::public.profile_status
      and p.deleted_at is null
      and coalesce(p.is_synthetic_user, false) = false;

    if active_super_admin_count <= 1 then
      raise exception 'The final active super admin cannot be removed.' using errcode = '23514';
    end if;
  end if;

  update public.profiles p
  set role = next_role
  where p.user_id = target_user_id;

  insert into public.admin_actions (admin_id, action, target_type, target_id, metadata)
  values (
    actor_id,
    'profile_role_changed',
    'profile',
    target_user_id,
    jsonb_build_object(
      'previous_role', previous_role,
      'next_role', next_role,
      'reason', normalized_reason
    )
  );

  return query
  select p.user_id, p.email, p.display_name, p.role, p.status, p.updated_at
  from public.profiles p
  where p.user_id = target_user_id;
end;
$$;

revoke all on function public.admin_assign_profile_role(uuid, public.user_role, text) from public, anon;
grant execute on function public.admin_assign_profile_role(uuid, public.user_role, text) to authenticated, service_role;

update public.feature_flags
set enabled = true
where key = 'admin_role_management';

comment on function public.admin_assign_profile_role(uuid, public.user_role, text)
is 'Super-admin-only role assignment with active-real-profile checks, final-super-admin protection, and admin audit logging.';

-- Prepared 2026-10-05; separate approval required before changing the live C02 guard.
-- Preserve identity, active real super-admin checks, row locking and all existing grants.
create or replace function language_private.require_admin() returns uuid
language plpgsql security definer set search_path = pg_catalog as $$
declare actor uuid := auth.uid();
begin
  if actor is null then raise exception using errcode = 'PT401', message = 'UNAUTHORIZED'; end if;
  if (auth.jwt()->>'role') is distinct from 'authenticated' then
    raise exception using errcode = 'PT403', message = 'FORBIDDEN';
  end if;
  perform 1 from public.profiles p where p.user_id = actor and p.role::text = 'super_admin'
    and p.status::text = 'active' and p.deleted_at is null and p.is_synthetic_user is not true for share;
  if not found then raise exception using errcode = 'PT403', message = 'FORBIDDEN'; end if;
  return actor;
end;
$$;

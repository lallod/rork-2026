-- Database-level admin access must match Edge Function admin authorization:
-- active, real, non-deleted admin profiles only.

create or replace function public.current_user_role()
returns public.user_role
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select p.role
      from public.profiles p
      where p.user_id = auth.uid()
        and p.deleted_at is null
        and p.status = 'active'
        and coalesce(p.is_synthetic_user, false) = false
    ),
    'member'::public.user_role
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.user_id = auth.uid()
      and p.role in ('admin'::public.user_role, 'super_admin'::public.user_role)
      and p.deleted_at is null
      and p.status = 'active'
      and coalesce(p.is_synthetic_user, false) = false
  );
$$;

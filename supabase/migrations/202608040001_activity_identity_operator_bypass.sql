-- Keep client-owned activity identities immutable while allowing trusted
-- database operators to perform retention, cleanup, and restore work.

create or replace function public.guard_activity_identity_immutable()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  column_name text;
  old_row jsonb := to_jsonb(old);
  new_row jsonb := to_jsonb(new);
begin
  if auth.role() = 'service_role'
    or public.is_admin()
    or session_user in ('postgres', 'supabase_admin') then
    return new;
  end if;

  foreach column_name in array tg_argv loop
    if (new_row -> column_name) is distinct from (old_row -> column_name) then
      raise exception 'Activity identity fields cannot be changed.'
        using errcode = '42501';
    end if;
  end loop;

  return new;
end;
$$;

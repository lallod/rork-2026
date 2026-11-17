alter table public.profiles
  add column if not exists is_synthetic_user boolean not null default false,
  add column if not exists synthetic_source text,
  add column if not exists created_by_admin_id uuid references public.profiles(user_id) on delete set null,
  add column if not exists created_from_admin_tool boolean not null default false,
  add column if not exists synthetic_batch_id uuid,
  add column if not exists synthetic_metadata jsonb not null default '{}';

do $$
begin
  alter table public.profiles
    add constraint profiles_synthetic_admin_tool_requires_synthetic
    check (created_from_admin_tool = false or is_synthetic_user = true);
exception when duplicate_object then null;
end $$;

create or replace function public.prevent_profile_synthetic_metadata_escalation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.role() = 'service_role' or public.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.is_synthetic_user is distinct from false
      or new.synthetic_source is not null
      or new.created_by_admin_id is not null
      or new.created_from_admin_tool is distinct from false
      or new.synthetic_batch_id is not null
      or new.synthetic_metadata is distinct from '{}'::jsonb then
      raise exception 'Only admins can set synthetic user metadata';
    end if;
  elsif tg_op = 'UPDATE' then
    if new.is_synthetic_user is distinct from old.is_synthetic_user
      or new.synthetic_source is distinct from old.synthetic_source
      or new.created_by_admin_id is distinct from old.created_by_admin_id
      or new.created_from_admin_tool is distinct from old.created_from_admin_tool
      or new.synthetic_batch_id is distinct from old.synthetic_batch_id
      or new.synthetic_metadata is distinct from old.synthetic_metadata then
      raise exception 'Only admins can change synthetic user metadata';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists prevent_profile_synthetic_metadata_escalation_trigger on public.profiles;
create trigger prevent_profile_synthetic_metadata_escalation_trigger
before insert or update on public.profiles
for each row execute function public.prevent_profile_synthetic_metadata_escalation();

create index if not exists profiles_synthetic_admin_idx
  on public.profiles(is_synthetic_user, synthetic_source, synthetic_batch_id)
  where is_synthetic_user = true and deleted_at is null;

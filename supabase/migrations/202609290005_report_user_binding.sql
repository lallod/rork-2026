-- The app links a user only for a direct profile report; content uses its own target.
create or replace function public.guard_report_user_binding()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if TG_OP = 'UPDATE' then
    if NEW.target_type is not distinct from OLD.target_type
       and NEW.target_id is not distinct from OLD.target_id
       and NEW.target_user_id is not distinct from OLD.target_user_id then
      return NEW;
    end if;
  end if;

  -- Preserve optional links and ON DELETE SET NULL without changing the report target.
  if NEW.target_user_id is null then
    return NEW;
  end if;

  if NEW.target_type is null
     or NEW.target_type not in ('profile', 'person', 'user')
     or NEW.target_user_id is distinct from NEW.target_id then
    raise exception 'Report user association does not match its target'
      using errcode = '42501';
  end if;

  return NEW;
end;
$$;

revoke all on function public.guard_report_user_binding() from public, anon, authenticated, service_role;

create trigger reports_user_binding_guard
before insert or update of target_user_id, target_type, target_id
on public.reports
for each row execute function public.guard_report_user_binding();

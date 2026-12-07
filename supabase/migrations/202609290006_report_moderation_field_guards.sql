-- Reporter input and internal moderation records must remain separate.
create or replace function public.guard_report_moderation_fields()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  -- Use the effective role, not session_user: SET ROLE must not inherit owner privileges.
  if current_user in ('postgres', 'supabase_admin', 'service_role') or public.is_admin() then
    return NEW;
  end if;

  if TG_OP = 'INSERT' then
    if NEW.resolution_note is not null
       or NEW.resolved_at is not null
       or NEW.resolved_by is not null
       or NEW.target_snapshot is distinct from '{}'::jsonb then
      raise exception 'Report moderation fields are managed by authorized reviewers'
        using errcode = '42501';
    end if;
  elsif NEW.resolution_note is distinct from OLD.resolution_note
     or NEW.resolved_at is distinct from OLD.resolved_at
     or NEW.resolved_by is distinct from OLD.resolved_by
     or NEW.target_snapshot is distinct from OLD.target_snapshot then
    raise exception 'Report moderation fields are managed by authorized reviewers'
      using errcode = '42501';
  end if;

  return NEW;
end;
$$;

revoke all on function public.guard_report_moderation_fields() from public, anon, authenticated, service_role;

create trigger reports_moderation_fields_guard
before insert or update of resolution_note, resolved_at, resolved_by, target_snapshot
on public.reports
for each row execute function public.guard_report_moderation_fields();

-- Private report targets require participation, independent of caller privileges.
-- Preserve existing cases when membership changes after submission.
create or replace function public.guard_private_report_target_membership()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  report_conversation_id uuid;
begin
  if tg_op = 'UPDATE' then
    if new.reporter_id is not distinct from old.reporter_id
      and new.target_type is not distinct from old.target_type
      and new.target_id is not distinct from old.target_id then
      return new;
    end if;
  end if;

  if new.target_type = 'conversation' then
    report_conversation_id := new.target_id;
  elsif new.target_type = 'message' then
    select message.conversation_id into report_conversation_id
    from public.messages message where message.id = new.target_id;
  else
    return new;
  end if;

  if report_conversation_id is null or not exists (
    select 1 from public.conversation_members member
    where member.conversation_id = report_conversation_id
      and member.user_id = new.reporter_id
  ) then
    raise exception 'Report target is not available to this reporter.' using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_private_report_target_membership() from public, anon, authenticated, service_role;

create trigger reports_private_target_membership_guard
before insert or update of reporter_id, target_type, target_id on public.reports
for each row execute function public.guard_private_report_target_membership();

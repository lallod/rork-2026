-- New reports on AI replies require the matching available parent content.
-- Keep historical cases reviewable after the content's availability changes.
create or replace function public.guard_report_synthetic_parent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  expected_child_type text;
  expected_parent_type text;
  parent_id uuid;
begin
  if tg_op = 'UPDATE' then
    if new.reporter_id is not distinct from old.reporter_id
      and new.target_type is not distinct from old.target_type
      and new.target_id is not distinct from old.target_id then
      return new;
    end if;
  end if;

  if new.status <> 'pending' then
    return new;
  end if;

  case new.target_type
    when 'comment', 'post_comment' then
      expected_child_type := 'post_comment';
      expected_parent_type := 'post';
    when 'answer' then
      expected_child_type := 'answer';
      expected_parent_type := 'question';
    when 'service_review' then
      expected_child_type := 'service_review';
      expected_parent_type := 'service';
    else
      return new;
  end case;

  select activity.parent_activity_id into parent_id
  from public.beta_synthetic_activities activity
  where activity.id = new.target_id
    and activity.activity_type = expected_child_type;

  -- Ordinary replies and real replies on AI content keep their existing guards.
  if not found then
    return new;
  end if;

  if parent_id is null or not public.is_visible_beta_synthetic_activity(
    parent_id, array[expected_parent_type]
  ) then
    raise exception 'Pending report target is not visible.' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_report_synthetic_parent() from public, anon, authenticated, service_role;

create trigger reports_synthetic_parent_guard
before insert or update of reporter_id, target_type, target_id on public.reports
for each row execute function public.guard_report_synthetic_parent();

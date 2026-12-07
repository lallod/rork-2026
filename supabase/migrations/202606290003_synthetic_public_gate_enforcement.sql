create or replace function public.enforce_synthetic_profile_public_gate()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  completion record;
begin
  if new.is_synthetic_user
    and new.deleted_at is null
    and (new.status = 'active' or new.profile_completed_at is not null) then
    select *
    into completion
    from public.profile_completion_report(new.user_id);

    if completion.is_profile_complete is distinct from true then
      raise exception 'Synthetic users cannot be activated before profile completion. Missing required fields: %', completion.missing_required;
    end if;

    if new.status = 'active' and completion.can_appear_publicly is distinct from true then
      raise exception 'Synthetic users cannot be active until they pass the public dating profile gate. Missing required fields: %', completion.missing_required;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists enforce_synthetic_profile_public_gate_trigger on public.profiles;
create trigger enforce_synthetic_profile_public_gate_trigger
after insert or update on public.profiles
for each row execute function public.enforce_synthetic_profile_public_gate();

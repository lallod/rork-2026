-- Serialize reciprocal dating-action inserts by canonical profile pair.

create or replace function public.guard_dating_action_pair_concurrency()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  pair_lock_key text;
begin
  pair_lock_key := least(new.actor_id::text, new.target_id::text)
    || ':' || greatest(new.actor_id::text, new.target_id::text);
  perform pg_advisory_xact_lock(hashtextextended(pair_lock_key, 0));
  return new;
end;
$$;

revoke all on function public.guard_dating_action_pair_concurrency() from public, anon, authenticated;

drop trigger if exists dating_actions_pair_concurrency_guard on public.dating_actions;
create trigger dating_actions_pair_concurrency_guard
before insert or update of actor_id, target_id on public.dating_actions
for each row
execute function public.guard_dating_action_pair_concurrency();

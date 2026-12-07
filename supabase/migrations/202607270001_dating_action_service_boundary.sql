-- Make dating actions server-authoritative so client-side limits cannot be bypassed.

create table if not exists public.dating_action_events (
  id bigint generated always as identity primary key,
  actor_id uuid not null references public.profiles(user_id) on delete cascade,
  target_id uuid not null references public.profiles(user_id) on delete cascade,
  action text not null check (action in ('like', 'pass', 'superlike', 'undo')),
  outcome text not null check (outcome in ('saved', 'removed', 'matched')),
  created_at timestamptz not null default now()
);

create index if not exists dating_action_events_actor_created_idx
  on public.dating_action_events(actor_id, created_at desc);

alter table public.dating_action_events enable row level security;
revoke all on table public.dating_action_events from public, anon, authenticated;
grant all on table public.dating_action_events to service_role;

delete from public.dating_actions older
using public.dating_actions newer
where older.actor_id = newer.actor_id
  and older.target_id = newer.target_id
  and (older.created_at, older.id) < (newer.created_at, newer.id);

create unique index if not exists dating_actions_actor_target_unique_idx
  on public.dating_actions(actor_id, target_id);

drop policy if exists "dating_actions_manage_own" on public.dating_actions;
drop policy if exists "dating_actions_select_own" on public.dating_actions;
create policy "dating_actions_select_own" on public.dating_actions
for select using (actor_id = (select auth.uid()));

revoke insert, update, delete on table public.dating_actions from anon, authenticated;
grant select on table public.dating_actions to authenticated;

create or replace function public.service_perform_dating_action(
  actor_user_id uuid,
  target_user_id uuid,
  action_value text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  normalized_action text := lower(trim(coalesce(action_value, '')));
  existing_action public.dating_action_type;
  existing_created_at timestamptz;
  saved_action public.dating_actions%rowtype;
  left_user_id uuid;
  right_user_id uuid;
  resulting_match_id uuid;
  resulting_matched boolean := false;
  active_tier text := 'free';
  max_daily_likes integer := 10;
  max_daily_superlikes integer := 3;
  used_daily_likes integer := 0;
  used_daily_superlikes integer := 0;
  recent_request_count integer := 0;
  utc_day_start timestamptz := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
  utc_day_end timestamptz := (date_trunc('day', now() at time zone 'UTC') + interval '1 day') at time zone 'UTC';
begin
  if actor_user_id is null or target_user_id is null or actor_user_id = target_user_id then
    raise exception 'A dating action requires two different profiles.' using errcode = '22023';
  end if;

  if normalized_action not in ('like', 'pass', 'superlike', 'undo') then
    raise exception 'Unsupported dating action.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(actor_user_id::text, 0));
  perform public.require_real_active_profile(actor_user_id, 'Dating action actor');
  perform public.require_real_active_profile(target_user_id, 'Dating action target');

  if public.has_block_between(actor_user_id, target_user_id)
    or not public.profile_meets_minimum_completion(actor_user_id)
    or not public.profile_meets_minimum_completion(target_user_id)
    or not public.can_view_public_profile(target_user_id, actor_user_id) then
    raise exception 'This profile is not available for dating actions.' using errcode = '42501';
  end if;

  select count(*)::integer
    into recent_request_count
  from public.dating_action_events event
  where event.actor_id = actor_user_id
    and event.created_at >= now() - interval '1 minute';

  if recent_request_count >= 60 then
    raise exception 'Too many dating actions. Try again in a minute.' using errcode = 'P0001';
  end if;

  select da.action, da.created_at
    into existing_action, existing_created_at
  from public.dating_actions da
  where da.actor_id = actor_user_id
    and da.target_id = target_user_id;

  if normalized_action = 'undo' then
    delete from public.dating_actions
    where actor_id = actor_user_id and target_id = target_user_id;

    update public.matches
    set unmatched_at = coalesce(unmatched_at, now())
    where (user_a_id = actor_user_id and user_b_id = target_user_id)
       or (user_a_id = target_user_id and user_b_id = actor_user_id);

    insert into public.dating_action_events(actor_id, target_id, action, outcome)
    values (actor_user_id, target_user_id, normalized_action, 'removed');

    return jsonb_build_object(
      'userId', actor_user_id,
      'profileId', target_user_id,
      'action', normalized_action,
      'matched', false,
      'removed', true,
      'resetAt', utc_day_end
    );
  end if;

  if existing_action::text = normalized_action then
    select m.id
      into resulting_match_id
    from public.matches m
    where m.unmatched_at is null
      and ((m.user_a_id = actor_user_id and m.user_b_id = target_user_id)
        or (m.user_a_id = target_user_id and m.user_b_id = actor_user_id))
    limit 1;

    return jsonb_build_object(
      'userId', actor_user_id,
      'profileId', target_user_id,
      'action', normalized_action,
      'createdAt', existing_created_at,
      'matched', resulting_match_id is not null,
      'matchId', resulting_match_id,
      'idempotent', true,
      'resetAt', utc_day_end
    );
  end if;

  select case when m.tier in ('premium', 'gold') then m.tier else 'free' end
    into active_tier
  from public.memberships m
  where m.user_id = actor_user_id
    and (
      m.status in ('active', 'restored')
      or (m.status = 'cancelled' and m.current_period_end > now())
    )
    and (m.current_period_end is null or m.current_period_end > now());

  active_tier := coalesce(active_tier, 'free');
  if active_tier = 'premium' then
    max_daily_likes := null;
    max_daily_superlikes := 3;
  elsif active_tier = 'gold' then
    max_daily_likes := null;
    max_daily_superlikes := 5;
  end if;

  select
    count(*) filter (where event.action = 'like')::integer,
    count(*) filter (where event.action = 'superlike')::integer
    into used_daily_likes, used_daily_superlikes
  from public.dating_action_events event
  where event.actor_id = actor_user_id
    and event.outcome in ('saved', 'matched')
    and event.created_at >= utc_day_start;

  if normalized_action = 'like' and max_daily_likes is not null and used_daily_likes >= max_daily_likes then
    raise exception 'Daily like limit reached.' using errcode = 'P0001';
  end if;
  if normalized_action = 'superlike' and used_daily_superlikes >= max_daily_superlikes then
    raise exception 'Daily Super Like limit reached.' using errcode = 'P0001';
  end if;

  delete from public.dating_actions
  where actor_id = actor_user_id and target_id = target_user_id;

  insert into public.dating_actions(actor_id, target_id, action)
  values (actor_user_id, target_user_id, normalized_action::public.dating_action_type)
  returning * into saved_action;

  if normalized_action in ('like', 'superlike') and exists (
    select 1
    from public.dating_actions reciprocal
    where reciprocal.actor_id = target_user_id
      and reciprocal.target_id = actor_user_id
      and reciprocal.action in ('like', 'superlike')
  ) then
    if actor_user_id::text < target_user_id::text then
      left_user_id := actor_user_id;
      right_user_id := target_user_id;
    else
      left_user_id := target_user_id;
      right_user_id := actor_user_id;
    end if;

    insert into public.matches(user_a_id, user_b_id, unmatched_at)
    values (left_user_id, right_user_id, null)
    on conflict (user_a_id, user_b_id)
    do update set unmatched_at = null
    returning id into resulting_match_id;
    resulting_matched := true;
  elsif normalized_action = 'pass' then
    update public.matches
    set unmatched_at = coalesce(unmatched_at, now())
    where unmatched_at is null
      and ((user_a_id = actor_user_id and user_b_id = target_user_id)
        or (user_a_id = target_user_id and user_b_id = actor_user_id));
  end if;

  insert into public.dating_action_events(actor_id, target_id, action, outcome)
  values (
    actor_user_id,
    target_user_id,
    normalized_action,
    case when resulting_matched then 'matched' else 'saved' end
  );

  return jsonb_build_object(
    'userId', saved_action.actor_id,
    'profileId', saved_action.target_id,
    'action', saved_action.action,
    'createdAt', saved_action.created_at,
    'matched', resulting_matched,
    'matchId', resulting_match_id,
    'plan', active_tier,
    'likesUsed', used_daily_likes + case when normalized_action = 'like' then 1 else 0 end,
    'superlikesUsed', used_daily_superlikes + case when normalized_action = 'superlike' then 1 else 0 end,
    'resetAt', utc_day_end
  );
end;
$$;

revoke all on function public.service_perform_dating_action(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.service_perform_dating_action(uuid, uuid, text) to service_role;

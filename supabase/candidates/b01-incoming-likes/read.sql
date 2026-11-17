-- Local candidate only. No broadening of dating_actions table access.
create or replace function public.my_incoming_dating_likes(
  before_created_at timestamptz default null,
  before_profile_id uuid default null
)
returns table (
  viewer_id uuid,
  profile_id uuid,
  display_name text,
  age integer,
  verified boolean,
  action text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  current_viewer uuid := auth.uid();
begin
  if current_viewer is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if not public.is_public_dating_profile(current_viewer) then
    raise exception 'Profile unavailable' using errcode = '42501';
  end if;
  if (before_created_at is null) <> (before_profile_id is null) then
    raise exception 'Invalid cursor' using errcode = '22023';
  end if;

  return query
  select current_viewer, p.user_id, p.display_name,
    extract(year from age(current_date, p.birthday))::integer,
    p.verified_at is not null, d.action::text, d.created_at
  from public.dating_actions d
  join public.profiles p on p.user_id = d.actor_id
  where d.target_id = current_viewer
    and d.actor_id <> current_viewer
    and d.action in ('like', 'superlike')
    and p.role::text = 'member'
    and public.can_view_public_profile(d.actor_id, current_viewer)
    and not exists (
      select 1 from public.profile_hides h
      where h.deleted_at is null
        and ((h.viewer_id = current_viewer and h.hidden_user_id = d.actor_id)
          or (h.viewer_id = d.actor_id and h.hidden_user_id = current_viewer))
    )
    and not exists (
      select 1 from public.dating_actions own_action
      where own_action.actor_id = current_viewer
        and own_action.target_id = d.actor_id
    )
    and (before_created_at is null
      or (d.created_at, d.actor_id) < (before_created_at, before_profile_id))
  order by d.created_at desc, d.actor_id desc
  limit 21;
end;
$$;

revoke all on function public.my_incoming_dating_likes(timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.my_incoming_dating_likes(timestamptz, uuid) to authenticated;

create or replace function public.has_active_paid_membership(profile_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.memberships m
    where m.user_id = profile_user_id
      and m.tier in ('premium', 'gold')
      and m.status in ('active', 'restored')
  );
$$;

create or replace function public.guard_premium_profile_visibility()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.profile_visibility = 'premium'
    and not public.has_active_paid_membership(new.user_id) then
    raise exception 'Premium profile visibility requires an active paid membership.';
  end if;

  return new;
end;
$$;

drop trigger if exists profiles_premium_visibility_guard on public.profiles;
create trigger profiles_premium_visibility_guard
before insert or update of user_id, profile_visibility on public.profiles
for each row
execute function public.guard_premium_profile_visibility();

drop trigger if exists user_settings_premium_visibility_guard on public.user_settings;
create trigger user_settings_premium_visibility_guard
before insert or update of user_id, profile_visibility on public.user_settings
for each row
execute function public.guard_premium_profile_visibility();

create or replace function public.sync_profile_visibility_from_user_settings()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.profiles
  set profile_visibility = new.profile_visibility,
      updated_at = now()
  where user_id = new.user_id
    and profile_visibility is distinct from new.profile_visibility;

  return new;
end;
$$;

drop trigger if exists user_settings_profile_visibility_sync on public.user_settings;
create trigger user_settings_profile_visibility_sync
after insert or update of profile_visibility on public.user_settings
for each row
execute function public.sync_profile_visibility_from_user_settings();

create or replace function public.cleanup_premium_visibility_without_paid_membership(profile_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.has_active_paid_membership(profile_user_id) then
    return;
  end if;

  update public.user_settings
  set profile_visibility = 'everyone',
      updated_at = now()
  where user_id = profile_user_id
    and profile_visibility = 'premium';

  update public.profiles
  set profile_visibility = 'everyone',
      updated_at = now()
  where user_id = profile_user_id
    and profile_visibility = 'premium';
end;
$$;

create or replace function public.cleanup_premium_visibility_membership_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  target_user_id uuid;
begin
  target_user_id := case when tg_op = 'DELETE' then old.user_id else new.user_id end;
  perform public.cleanup_premium_visibility_without_paid_membership(target_user_id);

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

update public.user_settings
set profile_visibility = 'everyone',
    updated_at = now()
where profile_visibility = 'premium'
  and not public.has_active_paid_membership(user_id);

update public.profiles
set profile_visibility = 'everyone',
    updated_at = now()
where profile_visibility = 'premium'
  and not public.has_active_paid_membership(user_id);

drop trigger if exists memberships_premium_visibility_cleanup on public.memberships;
drop trigger if exists memberships_premium_visibility_cleanup_insert_delete on public.memberships;
create trigger memberships_premium_visibility_cleanup_insert_delete
after insert or delete on public.memberships
for each row
execute function public.cleanup_premium_visibility_membership_trigger();

drop trigger if exists memberships_premium_visibility_cleanup_update on public.memberships;
create trigger memberships_premium_visibility_cleanup_update
after update of user_id, tier, status on public.memberships
for each row
execute function public.cleanup_premium_visibility_membership_trigger();

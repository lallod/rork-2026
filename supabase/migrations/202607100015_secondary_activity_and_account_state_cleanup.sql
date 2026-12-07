-- Keep secondary activity and account detail rows aligned with real available profiles.

create or replace function public.is_real_available_profile(profile_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.user_id = profile_user_id
      and p.deleted_at is null
      and p.status in ('incomplete', 'active')
      and coalesce(p.is_synthetic_user, false) = false
  )
$$;

create or replace function public.is_unavailable_public_profile(profile_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.user_id = profile_user_id
      and (
        p.deleted_at is not null
        or p.status in ('deleted', 'hidden', 'suspended')
        or coalesce(p.is_synthetic_user, false) = true
      )
  )
$$;

create or replace function public.is_unavailable_relationship_profile(profile_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_unavailable_public_profile(profile_user_id)
$$;

create or replace function public.cleanup_account_state_for_unavailable_profile(profile_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_unavailable_public_profile(profile_user_id) then
    return;
  end if;

  update public.user_settings
  set profile_visibility = 'none',
      show_online_status = false,
      show_read_receipts = false,
      message_permission = 'nobody',
      notification_preferences = jsonb_build_object('Push', false, 'Email', false, 'Sounds', false, 'Read receipts', false, 'Online status', false),
      updated_at = now()
  where user_id = profile_user_id;

  delete from public.user_locations
  where user_id = profile_user_id;

  delete from public.kurdish_culture_info
  where user_id = profile_user_id;

  delete from public.dating_preferences
  where user_id = profile_user_id;

  delete from public.onboarding_events
  where user_id = profile_user_id;
end;
$$;

create or replace function public.cleanup_secondary_activity_dependents()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.story_views sv
  where not public.is_real_active_profile(sv.viewer_id)
     or not public.is_visible_moderation_target('story', sv.story_id);

  delete from public.answer_reactions ar
  where not public.is_real_active_profile(ar.user_id)
     or not public.is_visible_moderation_target('answer', ar.answer_id);

  delete from public.message_read_receipts mrr
  where not public.is_real_active_profile(mrr.user_id)
     or not exists (
       select 1
       from public.messages m
       join public.conversations c on c.id = m.conversation_id
       where m.id = mrr.message_id
         and m.deleted_at is null
         and c.deleted_at is null
         and public.is_real_active_profile(m.sender_id)
         and not exists (
           select 1
           from public.conversation_members cm
           where cm.conversation_id = c.id
             and not public.is_real_active_profile(cm.user_id)
         )
     );

  update public.message_attachments ma
  set deleted_at = coalesce(ma.deleted_at, now())
  where ma.deleted_at is null
    and (
      not exists (
        select 1
        from public.messages m
        join public.conversations c on c.id = m.conversation_id
        where m.id = ma.message_id
          and m.deleted_at is null
          and c.deleted_at is null
          and public.is_real_active_profile(m.sender_id)
          and not exists (
            select 1
            from public.conversation_members cm
            where cm.conversation_id = c.id
              and not public.is_real_active_profile(cm.user_id)
          )
      )
      or (
        ma.media_asset_id is not null
        and not exists (
          select 1
          from public.media_assets asset
          where asset.id = ma.media_asset_id
            and asset.deleted_at is null
            and public.is_real_active_profile(asset.owner_id)
        )
      )
    );
end;
$$;

create or replace function public.cleanup_profile_secondary_dependents_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.cleanup_account_state_for_unavailable_profile(new.user_id);
  perform public.cleanup_public_content_for_unavailable_profile(new.user_id);
  perform public.cleanup_profile_media_dependents(new.user_id);
  perform public.cleanup_privacy_edges_for_unavailable_profile(new.user_id);
  perform public.cleanup_billing_membership_for_unavailable_profile(new.user_id);
  perform public.cleanup_secondary_activity_dependents();
  perform public.cleanup_saved_items_and_moderation_targets();
  perform public.cleanup_orphan_media_visibility_dependents();
  perform public.cleanup_orphan_privacy_edges();
  perform public.cleanup_orphan_billing_membership_dependents();
  return new;
end;
$$;

drop trigger if exists profiles_secondary_dependents_cleanup on public.profiles;
create trigger profiles_secondary_dependents_cleanup
after update of status, deleted_at, is_synthetic_user on public.profiles
for each row
when (
  new.deleted_at is not null
  or new.status in ('deleted', 'hidden', 'suspended')
  or coalesce(new.is_synthetic_user, false) = true
)
execute function public.cleanup_profile_secondary_dependents_trigger();

drop trigger if exists profiles_relationship_dependents_cleanup on public.profiles;
create trigger profiles_relationship_dependents_cleanup
after update of status, deleted_at, is_synthetic_user on public.profiles
for each row
when (
  new.deleted_at is not null
  or new.status in ('deleted', 'hidden', 'suspended')
  or coalesce(new.is_synthetic_user, false) = true
)
execute function public.cleanup_profile_relationship_dependents();

drop trigger if exists profiles_public_content_dependents_cleanup on public.profiles;
create trigger profiles_public_content_dependents_cleanup
after update of status, deleted_at, is_synthetic_user on public.profiles
for each row
when (
  new.deleted_at is not null
  or new.status in ('deleted', 'hidden', 'suspended')
  or coalesce(new.is_synthetic_user, false) = true
)
execute function public.cleanup_profile_public_content_dependents();

drop trigger if exists profiles_media_dependents_cleanup on public.profiles;
create trigger profiles_media_dependents_cleanup
after update of status, deleted_at, is_synthetic_user on public.profiles
for each row
when (
  new.deleted_at is not null
  or new.status in ('deleted', 'hidden', 'suspended')
  or coalesce(new.is_synthetic_user, false) = true
)
execute function public.cleanup_profile_media_dependents_trigger();

drop trigger if exists profiles_privacy_edges_cleanup on public.profiles;
create trigger profiles_privacy_edges_cleanup
after update of status, deleted_at, is_synthetic_user on public.profiles
for each row
when (
  new.deleted_at is not null
  or new.status in ('deleted', 'hidden', 'suspended')
  or coalesce(new.is_synthetic_user, false) = true
)
execute function public.cleanup_profile_privacy_edges_trigger();

drop trigger if exists profiles_billing_membership_dependents_cleanup on public.profiles;
create trigger profiles_billing_membership_dependents_cleanup
after update of status, deleted_at, is_synthetic_user on public.profiles
for each row
when (
  new.deleted_at is not null
  or new.status in ('deleted', 'hidden', 'suspended')
  or coalesce(new.is_synthetic_user, false) = true
)
execute function public.cleanup_profile_billing_membership_trigger();

create or replace function public.guard_user_settings_available_account()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_real_available_profile(new.user_id) then
    return new;
  end if;

  if new.profile_visibility = 'none'
    and coalesce(new.show_online_status, false) = false
    and coalesce(new.show_read_receipts, false) = false
    and new.message_permission = 'nobody' then
    return new;
  end if;

  raise exception 'User settings require an available real profile.';
end;
$$;

drop trigger if exists user_settings_available_account_guard on public.user_settings;
create trigger user_settings_available_account_guard
before insert or update of user_id, profile_visibility, show_online_status, show_read_receipts, message_permission on public.user_settings
for each row
execute function public.guard_user_settings_available_account();

create or replace function public.guard_available_account_row()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_real_available_profile(new.user_id) then
    raise exception 'Account detail row requires an available real profile.';
  end if;

  return new;
end;
$$;

drop trigger if exists user_locations_available_account_guard on public.user_locations;
create trigger user_locations_available_account_guard
before insert or update of user_id on public.user_locations
for each row
execute function public.guard_available_account_row();

drop trigger if exists kurdish_culture_info_available_account_guard on public.kurdish_culture_info;
create trigger kurdish_culture_info_available_account_guard
before insert or update of user_id on public.kurdish_culture_info
for each row
execute function public.guard_available_account_row();

drop trigger if exists dating_preferences_available_account_guard on public.dating_preferences;
create trigger dating_preferences_available_account_guard
before insert or update of user_id on public.dating_preferences
for each row
execute function public.guard_available_account_row();

drop trigger if exists onboarding_events_available_account_guard on public.onboarding_events;
create trigger onboarding_events_available_account_guard
before insert or update of user_id on public.onboarding_events
for each row
execute function public.guard_available_account_row();

create or replace function public.guard_story_view_visible_target()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.require_real_active_profile(new.viewer_id, 'Story view viewer');

  if not public.is_visible_moderation_target('story', new.story_id) then
    raise exception 'Story view target is not visible.';
  end if;

  return new;
end;
$$;

drop trigger if exists story_views_visible_target_guard on public.story_views;
create trigger story_views_visible_target_guard
before insert or update of story_id, viewer_id on public.story_views
for each row
execute function public.guard_story_view_visible_target();

create or replace function public.guard_answer_reaction_visible_target()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.require_real_active_profile(new.user_id, 'Answer reaction user');

  if not public.is_visible_moderation_target('answer', new.answer_id) then
    raise exception 'Answer reaction target is not visible.';
  end if;

  return new;
end;
$$;

drop trigger if exists answer_reactions_visible_target_guard on public.answer_reactions;
create trigger answer_reactions_visible_target_guard
before insert or update of answer_id, user_id on public.answer_reactions
for each row
execute function public.guard_answer_reaction_visible_target();

create or replace function public.is_visible_message_for_secondary_activity(message_row_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.messages m
    join public.conversations c on c.id = m.conversation_id
    where m.id = message_row_id
      and m.deleted_at is null
      and c.deleted_at is null
      and public.is_real_active_profile(m.sender_id)
      and not exists (
        select 1
        from public.conversation_members cm
        where cm.conversation_id = c.id
          and not public.is_real_active_profile(cm.user_id)
      )
  )
$$;

create or replace function public.guard_message_read_receipt_visible_target()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.require_real_active_profile(new.user_id, 'Message read receipt user');

  if not public.is_visible_message_for_secondary_activity(new.message_id) then
    raise exception 'Message read receipt target is not visible.';
  end if;

  return new;
end;
$$;

drop trigger if exists message_read_receipts_visible_target_guard on public.message_read_receipts;
create trigger message_read_receipts_visible_target_guard
before insert or update of message_id, user_id on public.message_read_receipts
for each row
execute function public.guard_message_read_receipt_visible_target();

create or replace function public.guard_message_attachment_visible_target()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null then
    return new;
  end if;

  if not public.is_visible_message_for_secondary_activity(new.message_id) then
    raise exception 'Message attachment target is not visible.';
  end if;

  if new.media_asset_id is not null and not exists (
    select 1
    from public.media_assets ma
    where ma.id = new.media_asset_id
      and ma.deleted_at is null
      and public.is_real_active_profile(ma.owner_id)
  ) then
    raise exception 'Message attachment media asset is not visible.';
  end if;

  return new;
end;
$$;

drop trigger if exists message_attachments_visible_target_guard on public.message_attachments;
create trigger message_attachments_visible_target_guard
before insert or update of message_id, media_asset_id, deleted_at on public.message_attachments
for each row
execute function public.guard_message_attachment_visible_target();

do $$
declare
  unavailable_profile_id uuid;
begin
  for unavailable_profile_id in
    select user_id
    from public.profiles
    where deleted_at is not null
      or status in ('deleted', 'hidden', 'suspended')
      or coalesce(is_synthetic_user, false) = true
  loop
    perform public.cleanup_account_state_for_unavailable_profile(unavailable_profile_id);
    perform public.cleanup_public_content_for_unavailable_profile(unavailable_profile_id);
    perform public.cleanup_profile_media_dependents(unavailable_profile_id);
    perform public.cleanup_privacy_edges_for_unavailable_profile(unavailable_profile_id);
    perform public.cleanup_billing_membership_for_unavailable_profile(unavailable_profile_id);
  end loop;

  perform public.cleanup_secondary_activity_dependents();
  perform public.cleanup_saved_items_and_moderation_targets();
  perform public.cleanup_orphan_media_visibility_dependents();
  perform public.cleanup_orphan_privacy_edges();
  perform public.cleanup_orphan_billing_membership_dependents();
end $$;

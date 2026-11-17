-- Reject new active content from unavailable profiles or against unavailable parent content.

create or replace function public.is_writable_service_provider(provider_row_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.service_providers sp
    where sp.id = provider_row_id
      and sp.deleted_at is null
      and sp.status not in ('hidden', 'deleted', 'rejected')
      and public.is_real_active_profile(sp.owner_id)
  )
$$;

create or replace function public.guard_media_asset_visible_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null or new.status in ('hidden', 'deleted', 'rejected') then
    return new;
  end if;

  perform public.require_real_active_profile(new.owner_id, 'Media asset owner');
  return new;
end;
$$;

drop trigger if exists media_assets_visible_owner_guard on public.media_assets;
create trigger media_assets_visible_owner_guard
before insert or update of owner_id, status, deleted_at on public.media_assets
for each row
execute function public.guard_media_asset_visible_owner();

create or replace function public.guard_profile_photo_visible_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null or new.status in ('hidden', 'deleted', 'rejected') then
    return new;
  end if;

  perform public.require_real_active_profile(new.user_id, 'Profile photo owner');

  if new.media_asset_id is not null and not exists (
    select 1
    from public.media_assets ma
    where ma.id = new.media_asset_id
      and ma.deleted_at is null
      and ma.owner_id = new.user_id
  ) then
    raise exception 'Profile photo media asset must belong to the same active profile.';
  end if;

  return new;
end;
$$;

drop trigger if exists profile_photos_visible_owner_guard on public.profile_photos;
create trigger profile_photos_visible_owner_guard
before insert or update of user_id, media_asset_id, status, deleted_at on public.profile_photos
for each row
execute function public.guard_profile_photo_visible_owner();

create or replace function public.guard_profile_verification_visible_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null or new.status in ('hidden', 'deleted', 'rejected') then
    return new;
  end if;

  perform public.require_real_active_profile(new.user_id, 'Profile verification owner');

  if new.selfie_media_asset_id is not null and not exists (
    select 1
    from public.media_assets ma
    where ma.id = new.selfie_media_asset_id
      and ma.deleted_at is null
      and ma.owner_id = new.user_id
  ) then
    raise exception 'Profile verification media asset must belong to the same active profile.';
  end if;

  return new;
end;
$$;

drop trigger if exists profile_verifications_visible_owner_guard on public.profile_verifications;
create trigger profile_verifications_visible_owner_guard
before insert or update of user_id, selfie_media_asset_id, status, deleted_at on public.profile_verifications
for each row
execute function public.guard_profile_verification_visible_owner();

create or replace function public.guard_post_visible_author()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null or new.status in ('hidden', 'deleted', 'rejected') then
    return new;
  end if;

  perform public.require_real_active_profile(new.author_id, 'Post author');
  return new;
end;
$$;

drop trigger if exists posts_visible_author_guard on public.posts;
create trigger posts_visible_author_guard
before insert or update of author_id, status, deleted_at on public.posts
for each row
execute function public.guard_post_visible_author();

create or replace function public.guard_post_media_visible_target()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null then
    return new;
  end if;

  if not exists (
    select 1
    from public.posts p
    where p.id = new.post_id
      and p.deleted_at is null
      and p.status = 'approved'
      and public.is_real_active_profile(p.author_id)
  ) then
    raise exception 'Post media requires a visible post.';
  end if;

  if new.media_asset_id is not null and not exists (
    select 1
    from public.media_assets ma
    where ma.id = new.media_asset_id
      and ma.deleted_at is null
      and public.is_real_active_profile(ma.owner_id)
  ) then
    raise exception 'Post media asset is not visible.';
  end if;

  return new;
end;
$$;

drop trigger if exists post_media_visible_target_guard on public.post_media;
create trigger post_media_visible_target_guard
before insert or update of post_id, media_asset_id, deleted_at on public.post_media
for each row
execute function public.guard_post_media_visible_target();

create or replace function public.guard_story_visible_author()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null or new.status in ('hidden', 'deleted', 'rejected') then
    return new;
  end if;

  perform public.require_real_active_profile(new.author_id, 'Story author');

  if new.media_asset_id is not null and not exists (
    select 1
    from public.media_assets ma
    where ma.id = new.media_asset_id
      and ma.deleted_at is null
      and public.is_real_active_profile(ma.owner_id)
  ) then
    raise exception 'Story media asset is not visible.';
  end if;

  return new;
end;
$$;

drop trigger if exists stories_visible_author_guard on public.stories;
create trigger stories_visible_author_guard
before insert or update of author_id, media_asset_id, status, deleted_at on public.stories
for each row
execute function public.guard_story_visible_author();

create or replace function public.guard_question_visible_author()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null or new.status in ('hidden', 'deleted', 'rejected') then
    return new;
  end if;

  perform public.require_real_active_profile(new.author_id, 'Question author');
  return new;
end;
$$;

drop trigger if exists questions_visible_author_guard on public.questions;
create trigger questions_visible_author_guard
before insert or update of author_id, status, deleted_at on public.questions
for each row
execute function public.guard_question_visible_author();

create or replace function public.guard_answer_visible_author_and_question()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null or new.status in ('hidden', 'deleted', 'rejected') then
    return new;
  end if;

  perform public.require_real_active_profile(new.author_id, 'Answer author');

  if not public.is_visible_moderation_target('question', new.question_id) then
    raise exception 'Answer requires a visible question.';
  end if;

  return new;
end;
$$;

drop trigger if exists answers_visible_author_question_guard on public.answers;
create trigger answers_visible_author_question_guard
before insert or update of question_id, author_id, status, deleted_at on public.answers
for each row
execute function public.guard_answer_visible_author_and_question();

create or replace function public.guard_event_visible_organizer()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null or new.status in ('hidden', 'deleted', 'rejected') then
    return new;
  end if;

  perform public.require_real_active_profile(new.organizer_id, 'Event organizer');
  return new;
end;
$$;

drop trigger if exists events_visible_organizer_guard on public.events;
create trigger events_visible_organizer_guard
before insert or update of organizer_id, status, deleted_at on public.events
for each row
execute function public.guard_event_visible_organizer();

create or replace function public.guard_service_provider_visible_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null or new.status in ('hidden', 'deleted', 'rejected') then
    return new;
  end if;

  perform public.require_real_active_profile(new.owner_id, 'Service provider owner');
  return new;
end;
$$;

drop trigger if exists service_providers_visible_owner_guard on public.service_providers;
create trigger service_providers_visible_owner_guard
before insert or update of owner_id, status, deleted_at on public.service_providers
for each row
execute function public.guard_service_provider_visible_owner();

create or replace function public.guard_service_visible_provider()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null or new.status in ('hidden', 'deleted', 'rejected') then
    return new;
  end if;

  if new.status = 'approved' then
    if not public.is_visible_saved_item('service', new.provider_id) then
      raise exception 'Approved service requires an approved visible provider.';
    end if;
  elsif not public.is_writable_service_provider(new.provider_id) then
    raise exception 'Service requires a writable provider.';
  end if;

  return new;
end;
$$;

drop trigger if exists services_visible_provider_guard on public.services;
create trigger services_visible_provider_guard
before insert or update of provider_id, status, deleted_at on public.services
for each row
execute function public.guard_service_visible_provider();

create or replace function public.guard_service_offering_visible_provider()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null or new.status in ('hidden', 'deleted', 'rejected') then
    return new;
  end if;

  if not public.is_writable_service_provider(new.provider_id) then
    raise exception 'Service offering requires a writable provider.';
  end if;

  if new.service_id is not null and not exists (
    select 1
    from public.services s
    where s.id = new.service_id
      and s.deleted_at is null
      and s.status not in ('hidden', 'deleted', 'rejected')
      and s.provider_id = new.provider_id
  ) then
    raise exception 'Service offering service must belong to the same writable provider.';
  end if;

  return new;
end;
$$;

drop trigger if exists service_offerings_visible_provider_guard on public.service_offerings;
create trigger service_offerings_visible_provider_guard
before insert or update of provider_id, service_id, status, deleted_at on public.service_offerings
for each row
execute function public.guard_service_offering_visible_provider();

create or replace function public.guard_service_listing_visible_provider()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status in ('cancelled', 'expired', 'rejected') then
    return new;
  end if;

  if new.status = 'active' then
    if not public.is_visible_saved_item('service', new.provider_id) then
      raise exception 'Active service listing requires an approved visible provider.';
    end if;
  elsif not public.is_writable_service_provider(new.provider_id) then
    raise exception 'Service listing requires a writable provider.';
  end if;

  return new;
end;
$$;

drop trigger if exists service_listings_visible_provider_guard on public.service_listings;
create trigger service_listings_visible_provider_guard
before insert or update of provider_id, status on public.service_listings
for each row
execute function public.guard_service_listing_visible_provider();

create or replace function public.guard_service_gallery_visible_service()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_visible_saved_item('service', new.service_id) then
    raise exception 'Service gallery requires a visible service.';
  end if;

  if new.media_asset_id is not null and not exists (
    select 1
    from public.media_assets ma
    where ma.id = new.media_asset_id
      and ma.deleted_at is null
      and public.is_real_active_profile(ma.owner_id)
  ) then
    raise exception 'Service gallery media asset is not visible.';
  end if;

  return new;
end;
$$;

drop trigger if exists service_gallery_visible_service_guard on public.service_gallery;
create trigger service_gallery_visible_service_guard
before insert or update of service_id, media_asset_id on public.service_gallery
for each row
execute function public.guard_service_gallery_visible_service();

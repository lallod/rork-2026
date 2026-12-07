-- Members may create content with the status chosen by the product flow, but
-- cannot approve, hide or otherwise moderate their own rows through direct API calls.

create or replace function public.guard_member_moderated_content()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  allowed_insert_status text := tg_argv[0];
  column_name text;
  old_row jsonb;
  new_row jsonb := to_jsonb(new);
  old_status text;
  new_status text := new_row->>'status';
  argument_index integer;
  review_resubmission_actor text := current_setting('kurdlove.service_review_resubmission', true);
begin
  if auth.role() = 'service_role'
    or public.is_admin()
    or session_user in ('postgres', 'supabase_admin') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new_status is distinct from allowed_insert_status then
      raise exception 'The initial moderation status is not allowed.' using errcode = '42501';
    end if;
    return new;
  end if;

  old_row := to_jsonb(old);
  old_status := old_row->>'status';

  if tg_table_name = 'service_reviews'
    and review_resubmission_actor = coalesce(auth.uid()::text, '')
    and new_status = 'pending'
    and new_row->>'reviewer_id' = coalesce(auth.uid()::text, '') then
    return new;
  end if;

  if new_status is distinct from old_status then
    raise exception 'Members cannot change moderation status.' using errcode = '42501';
  end if;

  if old_status is distinct from 'pending'
    and (not (new_row ? 'deleted_at') or new_row->>'deleted_at' is null) then
    for argument_index in 1..(tg_nargs - 1) loop
      column_name := tg_argv[argument_index];
      if (new_row -> column_name) is distinct from (old_row -> column_name) then
        raise exception 'Published content must be resubmitted for moderation before editing.' using errcode = '42501';
      end if;
    end loop;
  end if;

  return new;
end;
$$;

drop trigger if exists posts_member_moderation_guard on public.posts;
create trigger posts_member_moderation_guard before insert or update on public.posts
for each row execute function public.guard_member_moderated_content('approved', 'body', 'hashtags');

drop trigger if exists post_comments_member_moderation_guard on public.post_comments;
create trigger post_comments_member_moderation_guard before insert or update on public.post_comments
for each row execute function public.guard_member_moderated_content('approved', 'body');

drop trigger if exists stories_member_moderation_guard on public.stories;
create trigger stories_member_moderation_guard before insert or update on public.stories
for each row execute function public.guard_member_moderated_content('approved', 'caption', 'media_asset_id');

drop trigger if exists service_providers_member_moderation_guard on public.service_providers;
create trigger service_providers_member_moderation_guard before insert or update on public.service_providers
for each row execute function public.guard_member_moderated_content('pending', 'display_name', 'bio');

drop trigger if exists services_member_moderation_guard on public.services;
create trigger services_member_moderation_guard before insert or update on public.services
for each row execute function public.guard_member_moderated_content('pending', 'category_id', 'title', 'description', 'price_label', 'location_label');

drop trigger if exists service_reviews_member_moderation_guard on public.service_reviews;
create trigger service_reviews_member_moderation_guard before insert or update on public.service_reviews
for each row execute function public.guard_member_moderated_content('pending', 'rating', 'body');

drop trigger if exists events_member_moderation_guard on public.events;
create trigger events_member_moderation_guard before insert or update on public.events
for each row execute function public.guard_member_moderated_content('pending', 'title', 'description', 'starts_at', 'ends_at', 'city', 'country', 'latitude', 'longitude');

drop trigger if exists questions_member_moderation_guard on public.questions;
create trigger questions_member_moderation_guard before insert or update on public.questions
for each row execute function public.guard_member_moderated_content('pending', 'title', 'body', 'category', 'city', 'country', 'language', 'is_anonymous', 'visibility');

drop trigger if exists answers_member_moderation_guard on public.answers;
create trigger answers_member_moderation_guard before insert or update on public.answers
for each row execute function public.guard_member_moderated_content('pending', 'body');

drop trigger if exists profile_photos_member_moderation_guard on public.profile_photos;
create trigger profile_photos_member_moderation_guard before insert or update on public.profile_photos
for each row execute function public.guard_member_moderated_content('approved', 'media_asset_id', 'storage_path');

drop trigger if exists profile_verifications_member_moderation_guard on public.profile_verifications;
create trigger profile_verifications_member_moderation_guard before insert or update on public.profile_verifications
for each row execute function public.guard_member_moderated_content('pending', 'selfie_media_asset_id');

drop trigger if exists reports_member_moderation_guard on public.reports;
create trigger reports_member_moderation_guard before insert or update on public.reports
for each row execute function public.guard_member_moderated_content('pending', 'target_type', 'target_id', 'reason', 'details', 'evidence_media_asset_ids');

create or replace function public.submit_service_review(
  target_service_id uuid,
  review_body text,
  review_rating integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  saved_review public.service_reviews%rowtype;
begin
  if current_user_id is null or not public.is_real_active_profile(current_user_id) then
    raise exception 'An active member account is required.';
  end if;
  if review_rating not between 1 and 5 then
    raise exception 'Rating must be between 1 and 5.';
  end if;
  if char_length(trim(coalesce(review_body, ''))) > 2000 then
    raise exception 'Review is too long.';
  end if;
  if not exists (
    select 1
    from public.services service
    join public.service_providers provider on provider.id = service.provider_id
    where service.id = target_service_id
      and service.deleted_at is null
      and service.status = 'approved'
      and provider.deleted_at is null
      and provider.status = 'approved'
      and provider.owner_id <> current_user_id
      and public.is_real_active_profile(provider.owner_id)
      and not public.has_block_between(current_user_id, provider.owner_id)
  ) then
    raise exception 'Service is not available for review.';
  end if;

  perform set_config('kurdlove.service_review_resubmission', current_user_id::text, true);

  insert into public.service_reviews (service_id, reviewer_id, rating, body, status, deleted_at)
  values (target_service_id, current_user_id, review_rating, nullif(trim(coalesce(review_body, '')), ''), 'pending', null)
  on conflict (service_id, reviewer_id) do update set
    rating = excluded.rating,
    body = excluded.body,
    status = 'pending',
    deleted_at = null
  returning * into saved_review;

  return to_jsonb(saved_review);
end;
$$;

revoke all on function public.guard_member_moderated_content() from public;
revoke all on function public.submit_service_review(uuid, text, integer) from public, anon;
grant execute on function public.submit_service_review(uuid, text, integer) to authenticated;

notify pgrst, 'reload schema';

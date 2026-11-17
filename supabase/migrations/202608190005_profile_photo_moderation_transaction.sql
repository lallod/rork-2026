-- Keep photo, media, queue, review and audit state synchronized. This function
-- is callable only by the service role after the Edge Function has verified an
-- active administrator with MFA policy applied.

create or replace function public.admin_moderate_profile_photo_media(
  profile_photo_id_value uuid,
  decision_value public.moderation_status,
  reason_detail_value text,
  reviewer_id_value uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  photo_row public.profile_photos%rowtype;
  normalized_reason text := nullif(left(trim(coalesce(reason_detail_value, '')), 1000), '');
  queue_status text;
begin
  if not exists (
    select 1
    from public.profiles reviewer
    where reviewer.user_id = reviewer_id_value
      and reviewer.role in ('admin', 'super_admin')
      and reviewer.status = 'active'
      and reviewer.deleted_at is null
      and coalesce(reviewer.is_synthetic_user, false) = false
  ) then
    raise exception 'An active real administrator is required.';
  end if;
  if decision_value not in ('approved', 'rejected', 'hidden') then
    raise exception 'Unsupported profile photo moderation decision.';
  end if;

  select *
  into photo_row
  from public.profile_photos
  where id = profile_photo_id_value
    and deleted_at is null
  for update;

  if photo_row.id is null then
    raise exception 'Profile photo not found.';
  end if;

  update public.profile_photos
  set
    status = decision_value,
    reviewed_at = now(),
    reviewed_by = reviewer_id_value,
    rejection_reason = case
      when decision_value = 'approved' then null
      else coalesce(normalized_reason, 'Photo did not pass moderation review.')
    end
  where id = profile_photo_id_value;

  if photo_row.media_asset_id is not null then
    update public.media_assets
    set status = decision_value
    where id = photo_row.media_asset_id;

    insert into public.media_moderation_decisions (
      media_asset_id,
      profile_photo_id,
      decision,
      reason_code,
      reason_detail,
      reviewer_id
    ) values (
      photo_row.media_asset_id,
      profile_photo_id_value,
      decision_value,
      case when decision_value = 'approved' then 'approved' else 'manual_review' end,
      normalized_reason,
      reviewer_id_value
    );
  end if;

  queue_status := case
    when decision_value = 'approved' then 'approved'
    when decision_value = 'rejected' then 'rejected'
    else 'hidden'
  end;

  update public.content_moderation_queue
  set
    status = queue_status,
    reviewed_at = now(),
    reviewed_by = reviewer_id_value
  where target_type = 'profile_photo'
    and target_id = profile_photo_id_value
    and status = 'pending';

  update public.profile_photo_reviews
  set
    status = decision_value,
    reviewed_at = now(),
    reviewed_by = reviewer_id_value
  where profile_photo_id = profile_photo_id_value
    and status = 'pending';

  insert into public.admin_actions (
    admin_id,
    action,
    target_type,
    target_id,
    metadata
  ) values (
    reviewer_id_value,
    'admin_moderate_profile_photo_media',
    'profile_photo',
    profile_photo_id_value,
    jsonb_build_object(
      'status', decision_value,
      'reason', normalized_reason,
      'mediaAssetId', photo_row.media_asset_id,
      'pipelineVersion', 2
    )
  );

  insert into public.moderation_status_events (
    target_type,
    target_id,
    previous_status,
    next_status,
    actor_id,
    reason,
    metadata
  ) values (
    'profile_photo',
    profile_photo_id_value,
    photo_row.status::text,
    decision_value::text,
    reviewer_id_value,
    coalesce(normalized_reason, format('Admin set profile photo status to %s.', decision_value)),
    jsonb_build_object('source', 'admin-moderate-content', 'mediaAssetId', photo_row.media_asset_id)
  );

  return jsonb_build_object(
    'moderated', true,
    'profilePhotoId', profile_photo_id_value,
    'mediaAssetId', photo_row.media_asset_id,
    'previousStatus', photo_row.status,
    'status', decision_value
  );
end;
$$;

revoke all on function public.admin_moderate_profile_photo_media(uuid, public.moderation_status, text, uuid) from public, anon, authenticated;
grant execute on function public.admin_moderate_profile_photo_media(uuid, public.moderation_status, text, uuid) to service_role;

notify pgrst, 'reload schema';

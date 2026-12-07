-- B01 inactive candidate. Apply only with the member-translation staging rollout.
-- Keep existing share permissions and stored messages unchanged; use the canonical AI caption.
create or replace function public.resolve_beta_message_share(kind text, entity_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  viewer uuid := auth.uid();
  share_owner_id uuid;
  title text;
  image text;
  asset_id uuid;
  photo_path text;
  route_id text := entity_id::text;
  synthetic boolean := false;
  item record;
begin
  if viewer is null or entity_id is null or kind is null or kind not in ('post','event','service','profile') then return null; end if;
  if kind = 'profile' then
    select p.user_id, p.display_name into share_owner_id, title from public.profiles p
      where p.user_id=entity_id and public.can_view_public_profile(p.user_id,viewer)
        and public.is_real_active_profile(p.user_id);
    if found then
      select a.external_url, a.storage_path into image, photo_path from public.profile_photos pp
        join public.media_assets a on a.id=pp.media_asset_id and a.owner_id=pp.user_id
        where pp.user_id=share_owner_id and pp.status='approved' and pp.deleted_at is null
          and a.bucket='profile-photos' and a.status='approved' and a.deleted_at is null
          and not exists(select 1 from public.profile_photo_privacy_settings settings
            where settings.user_id=pp.user_id and settings.visibility_mode<>'visible')
        order by pp.is_primary desc, pp.sort_order, pp.id limit 1;
    elsif public.is_visible_beta_synthetic_profile(entity_id) then
      select p.id, p.display_name into share_owner_id, title from public.beta_synthetic_profiles p where p.id=entity_id;
      select photo.external_url into image from public.synthetic_photo_pool photo
        join public.beta_synthetic_profiles p on p.photo_identity_key=photo.identity_key
        where p.id=entity_id and photo.image_slot=0 and photo.status='available' and photo.deleted_at is null limit 1;
      synthetic := true;
    end if;
  elsif kind='event' then
    select e.organizer_id,e.title,e.cover_media_asset_id,e.cover_image_url into share_owner_id,title,asset_id,image
      from public.events e where e.id=entity_id and e.status='approved' and e.deleted_at is null
        and e.visibility='public' and public.is_real_active_profile(e.organizer_id);
  elsif kind='post' then
    select p.author_id,left(p.body,300) into share_owner_id,title from public.posts p
      where p.id=entity_id and p.status='approved' and p.deleted_at is null
        and p.visibility='public' and public.is_real_active_profile(p.author_id);
    if found then
      select pm.media_asset_id,pm.media_url into asset_id,image from public.post_media pm
        where pm.post_id=entity_id and pm.deleted_at is null order by pm.sort_order,pm.id limit 1;
    end if;
  elsif kind='service' then
    select p.owner_id,coalesce(nullif(p.business_name,''),p.display_name),coalesce(p.profile_media_asset_id,p.cover_media_asset_id)
      into share_owner_id,title,asset_id from public.service_providers p
      where p.id=entity_id and public.is_public_service_provider(p.id);
  end if;

  if share_owner_id is null and kind<>'profile' and public.is_visible_beta_synthetic_activity(entity_id,array[kind]) then
    select a.actor_profile_id,a.payload into item from public.beta_synthetic_activities a where a.id=entity_id;
    share_owner_id := item.actor_profile_id;
    title := case kind when 'event' then item.payload->>'title' when 'service' then item.payload->>'businessName'
      else coalesce(nullif(item.payload->>'caption',''), item.payload->>'content') end;
    image := case kind when 'event' then item.payload->>'cover' when 'service' then item.payload->>'profileImage' else item.payload->>'mediaUrl' end;
    route_id := 'ai:' || entity_id::text;
    synthetic := true;
  end if;
  if share_owner_id is null then return null; end if;
  if synthetic then
    if exists(select 1 from public.beta_synthetic_profile_interactions i
      where i.user_id=viewer and i.profile_id=share_owner_id and i.interaction_type='block') then return null; end if;
    title := 'AI test: ' || coalesce(nullif(title,''),kind);
  elsif public.has_block_between(viewer,share_owner_id) then return null;
  end if;
  if asset_id is not null then
    -- An attached asset takes precedence; do not fall back to a legacy URL if it is unavailable.
    image := null;
    if not exists(select 1 from public.media_assets a where a.id=asset_id and a.owner_id=share_owner_id
      and a.status='approved' and a.deleted_at is null and a.bucket in ('post-media','event-media','service-media')) then
      asset_id := null;
    end if;
  end if;
  return jsonb_build_object('type',kind,'id',entity_id::text,'routeId',route_id,'title',left(coalesce(title,''),300),
    'image',image,'mediaAssetId',asset_id,'profilePath',photo_path,'isSynthetic',synthetic);
end;
$$;
revoke all on function public.resolve_beta_message_share(text,uuid) from public,anon,authenticated;

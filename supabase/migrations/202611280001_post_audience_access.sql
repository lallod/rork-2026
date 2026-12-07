-- N118: one caller-bound audience decision, composed with the existing
-- profile/moderation policies. No historical content is rewritten.
do $$ begin
  if not exists(select 1 from storage.buckets where id='post-media' and public=false) then
    raise exception 'A private post-media bucket is required before enabling post audiences.';
  end if;
end $$;

create or replace function public.post_audience_allows(author_value uuid, visibility_value text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(
    public.is_admin()
    or author_value = (select auth.uid())
    or (
      not public.has_block_between((select auth.uid()), author_value)
      and (
        visibility_value = 'public'
        or (visibility_value = 'followers' and (select auth.uid()) is not null and exists (
          select 1 from public.profile_follows f
          where f.follower_id = (select auth.uid()) and f.followed_id = author_value
            and f.deleted_at is null
            and public.is_real_active_profile(f.follower_id)
            and public.is_real_active_profile(f.followed_id)
            and public.can_view_public_profile(f.followed_id,(select auth.uid()))
        ))
      )
    ), false);
$$;
revoke all on function public.post_audience_allows(uuid,text) from public,anon,authenticated;
grant execute on function public.post_audience_allows(uuid,text) to anon,authenticated;

create or replace function public.post_audience_contract()
returns integer language sql stable set search_path = '' as $$ select 1 $$;
revoke all on function public.post_audience_contract() from public,anon,authenticated;
grant execute on function public.post_audience_contract() to authenticated;

drop policy if exists posts_audience_read_guard on public.posts;
create policy posts_audience_read_guard on public.posts
as restrictive for select to anon,authenticated
using (public.post_audience_allows(author_id,visibility));

-- A previously public post/image cannot silently become a private object.
-- Audience editing is not part of this contract; ordinary text/moderation/
-- deletion updates remain governed by their existing policies.
create or replace function public.guard_post_audience_identity()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.visibility is null or new.visibility not in ('public','followers','private') then
      raise exception 'Invalid post visibility.' using errcode='22023';
    end if;
    if new.visibility <> 'public' and public.post_audience_contract() <> 1 then
      raise exception 'Post visibility is unavailable.' using errcode='42501';
    end if;
  elsif new.visibility is distinct from old.visibility
    or (new.author_id is distinct from old.author_id and (new.visibility <> 'public' or old.visibility <> 'public')) then
    raise exception 'Post audience and owner cannot be changed.' using errcode='42501';
  end if;
  return new;
end;
$$;
create trigger posts_audience_identity_guard before insert or update of visibility,author_id
on public.posts for each row execute function public.guard_post_audience_identity();

-- Restricted paths are private before attachment, and are bound to exactly
-- one post ID. This prevents public asset reuse and cross-post races without
-- a mutable privacy flag on an existing object.
create or replace function public.guard_post_audience_media()
returns trigger language plpgsql security definer set search_path = '' as $$
declare parent public.posts; asset public.media_assets;
begin
  if new.deleted_at is not null then return new; end if;
  select * into parent from public.posts where id=new.post_id;
  if not found then raise exception 'Post is unavailable.' using errcode='42501'; end if;
  if new.media_asset_id is not null then
    select * into asset from public.media_assets where id=new.media_asset_id;
  end if;
  if parent.visibility in ('private','followers') then
    if new.media_asset_id is null or asset.id is null or new.media_url is not null or new.media_type <> 'image'
      or asset.owner_id is distinct from parent.author_id or asset.bucket::text <> 'post-media'
      or asset.external_url is not null or asset.deleted_at is not null
      or asset.status::text not in ('approved','pending')
      or asset.storage_path is distinct from parent.author_id::text || '/restricted-posts/' || parent.id::text || '/' || asset.id::text || '.jpg' then
      raise exception 'Restricted post media must use its own protected upload.' using errcode='42501';
    end if;
  elsif asset.storage_path like '%/restricted-posts/%' then
    raise exception 'Protected media cannot be published publicly.' using errcode='42501';
  end if;
  return new;
end;
$$;
create trigger post_media_audience_reference_guard
before insert or update of post_id,media_asset_id,media_url,media_type,deleted_at on public.post_media
for each row execute function public.guard_post_audience_media();

create or replace function public.guard_restricted_post_asset_identity()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.bucket::text='post-media' and old.storage_path like '%/restricted-posts/%'
    and (new.bucket is distinct from old.bucket or new.storage_path is distinct from old.storage_path
      or new.owner_id is distinct from old.owner_id or new.external_url is distinct from old.external_url) then
    raise exception 'Protected upload identity cannot be changed.' using errcode='42501';
  end if;
  return new;
end;
$$;
create trigger media_assets_restricted_post_identity_guard
before update of bucket,storage_path,owner_id,external_url on public.media_assets
for each row execute function public.guard_restricted_post_asset_identity();

-- Preserve existing permissive grants. A restrictive policy cannot grant
-- access on its own. Owner metadata remains available for upload recovery.
create policy media_assets_post_parent_guard on public.media_assets
as restrictive for select to anon,authenticated using (
  bucket::text <> 'post-media' or owner_id=(select auth.uid()) or public.is_admin()
  or exists (
    select 1 from public.post_media pm join public.posts p on p.id=pm.post_id
    where pm.media_asset_id=media_assets.id and pm.deleted_at is null
      and p.status='approved' and p.deleted_at is null
  )
);

-- Clients cannot mint bearer links or directly read protected storage, even
-- before publication. The authenticated media function reads bytes only after
-- a current parent authorization check. Other buckets/public post paths retain
-- their existing policies. Service-role access stays server-side.
create or replace function public.post_storage_direct_read_allowed(path_value text)
returns boolean language sql stable security definer set search_path = '' as $$
  select path_value is not null and path_value not like '%/restricted-posts/%'
    and not exists (
      select 1 from public.media_assets a join public.post_media pm on pm.media_asset_id=a.id
        join public.posts p on p.id=pm.post_id
      where a.bucket::text='post-media' and a.storage_path=path_value and p.visibility<>'public'
    );
$$;
revoke all on function public.post_storage_direct_read_allowed(text) from public,anon,authenticated;
grant execute on function public.post_storage_direct_read_allowed(text) to anon,authenticated;

create policy storage_restricted_post_no_direct_read on storage.objects
as restrictive for select to anon,authenticated using (
  bucket_id <> 'post-media' or public.post_storage_direct_read_allowed(name)
);

-- Owner-bound upload receipt only: no object URL/bytes, no arbitrary owner/path.
-- Direct storage SELECT stays denied, including during a lost upload response.
create or replace function public.inspect_restricted_post_upload(post_id_value uuid,asset_id_value uuid)
returns table(mime_type text,byte_size bigint)
language sql stable security definer set search_path = '' as $$
  select o.metadata->>'mimetype',(o.metadata->>'size')::bigint
  from storage.objects o
  where (select auth.uid()) is not null and public.is_real_active_profile((select auth.uid()))
    and o.bucket_id='post-media'
    and o.name=(select auth.uid())::text || '/restricted-posts/' || post_id_value::text || '/' || asset_id_value::text || '.jpg'
    and o.metadata->>'mimetype'='image/jpeg'
    and (o.metadata->>'size')::bigint between 1 and 5242880;
$$;
revoke all on function public.inspect_restricted_post_upload(uuid,uuid) from public,anon,authenticated;
grant execute on function public.inspect_restricted_post_upload(uuid,uuid) to authenticated;

create or replace function public.read_post_access(post_ids uuid[])
returns table(id uuid,visibility text)
language plpgsql stable security invoker set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'Authentication required.' using errcode='42501'; end if;
  if post_ids is null or cardinality(post_ids)>100 or array_position(post_ids,null) is not null then
    raise exception 'Invalid post IDs.' using errcode='22023';
  end if;
  return query select p.id,p.visibility from public.posts p
    where p.id=any(post_ids) and p.status='approved' and p.deleted_at is null;
end;
$$;
revoke all on function public.read_post_access(uuid[]) from public,anon,authenticated;
grant execute on function public.read_post_access(uuid[]) to authenticated;

create or replace function public.resolve_post_media_reference(post_id_value uuid,asset_id_value uuid)
returns table(bucket text,storage_path text,mime_type text,byte_size bigint)
language sql stable security invoker set search_path = '' as $$
  select a.bucket::text,a.storage_path,a.mime_type,a.byte_size
  from public.posts p join public.post_media pm on pm.post_id=p.id
    join public.media_assets a on a.id=pm.media_asset_id
  where (select auth.uid()) is not null and p.id=post_id_value and a.id=asset_id_value
    and p.visibility in ('private','followers')
    and (public.is_admin() or (p.status='approved' and p.deleted_at is null and pm.deleted_at is null))
    and pm.media_url is null and pm.media_type='image'
    and a.bucket::text='post-media' and a.owner_id=p.author_id
    and a.external_url is null and (public.is_admin() or (a.deleted_at is null and a.status='approved'))
    and a.storage_path=p.author_id::text || '/restricted-posts/' || p.id::text || '/' || a.id::text || '.jpg'
    and a.mime_type='image/jpeg' and a.byte_size between 1 and 5242880
  limit 1;
$$;
revoke all on function public.resolve_post_media_reference(uuid,uuid) from public,anon,authenticated;
grant execute on function public.resolve_post_media_reference(uuid,uuid) to authenticated;

-- Write predicates must not use reporting permission as a substitute for
-- current audience access. The existing identity/profile guards still apply.
create or replace function public.guard_post_reaction_visible_target()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_real_active_profile(new.user_id,'Post reaction user');
  if not exists(select 1 from public.posts p where p.id=new.post_id
    and p.deleted_at is null and p.status='approved'
    and public.is_real_active_profile(p.author_id)
    and public.post_audience_allows(p.author_id,p.visibility)
    and not public.has_block_between(new.user_id,p.author_id)) then
    raise exception 'Post reaction target is not visible.' using errcode='42501';
  end if;
  return new;
end;
$$;

create or replace function public.guard_post_comment_reaction_visible_target()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_real_active_profile(new.user_id,'Post comment reaction user');
  if not exists(select 1 from public.post_comments c join public.posts p on p.id=c.post_id
    where c.id=new.comment_id and c.deleted_at is null and c.status='approved'
      and p.deleted_at is null and p.status='approved'
      and public.is_real_active_profile(c.author_id) and public.is_real_active_profile(p.author_id)
      and (c.author_id=new.user_id or public.can_view_public_profile(c.author_id,new.user_id))
      and public.post_audience_allows(p.author_id,p.visibility)
      and not public.has_block_between(new.user_id,c.author_id)
      and not public.has_block_between(new.user_id,p.author_id)) then
    raise exception 'Post comment reaction target is not visible.' using errcode='42501';
  end if;
  return new;
end;
$$;

create or replace function public.guard_post_comment_visible_target()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public.is_admin() then return new; end if;
  if tg_op='UPDATE' and new.author_id=(select auth.uid()) and new.deleted_at is not null
    and new.body is not distinct from old.body and new.post_id is not distinct from old.post_id
    and new.author_id is not distinct from old.author_id then return new; end if;
  perform public.require_real_active_profile(new.author_id,'Post comment author');
  if not exists(select 1 from public.posts p where p.id=new.post_id
    and p.deleted_at is null and p.status='approved'
    and public.is_real_active_profile(p.author_id)
    and public.post_audience_allows(p.author_id,p.visibility)
    and not public.has_block_between(new.author_id,p.author_id)) then
    raise exception 'Post comment target is not visible.' using errcode='42501';
  end if;
  return new;
end;
$$;
drop trigger if exists post_comments_visible_target_guard on public.post_comments;
create trigger post_comments_visible_target_guard before insert or update on public.post_comments
for each row execute function public.guard_post_comment_visible_target();

-- Retain one's own comment for deletion/receipts after revocation. This
-- exception contains no parent caption/image; client threads also require
-- current parent authorization before displaying their content.
drop policy if exists comments_parent_read_guard on public.post_comments;
create policy comments_parent_read_guard on public.post_comments
as restrictive for select to anon,authenticated using (
  public.is_admin() or author_id=(select auth.uid())
  or exists(select 1 from public.posts p where p.id=post_comments.post_id
    and p.status='approved' and p.deleted_at is null)
);

revoke all on function public.guard_post_audience_identity() from public,anon,authenticated;
revoke all on function public.guard_post_audience_media() from public,anon,authenticated;
revoke all on function public.guard_restricted_post_asset_identity() from public,anon,authenticated;
revoke all on function public.guard_post_reaction_visible_target() from public,anon,authenticated;
revoke all on function public.guard_post_comment_reaction_visible_target() from public,anon,authenticated;
revoke all on function public.guard_post_comment_visible_target() from public,anon,authenticated;

-- Shared cards re-resolve for the receiving account; restricted cards retain no caption/image.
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
  post_audience text;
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
    select p.author_id,left(p.body,300),p.visibility into share_owner_id,title,post_audience from public.posts p
      where p.id=entity_id and p.status='approved' and p.deleted_at is null
        and public.post_audience_allows(p.author_id,p.visibility) and public.is_real_active_profile(p.author_id);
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
    title := case kind when 'event' then item.payload->>'title' when 'service' then item.payload->>'businessName' else item.payload->>'content' end;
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
  if kind='post' and post_audience in ('private','followers') then
    -- A chat receipt is an ID-only reference. Content is read in the guarded post view.
    title := 'Post'; image := null; asset_id := null;
  end if;
  return jsonb_build_object('type',kind,'id',entity_id::text,'routeId',route_id,'title',left(coalesce(title,''),300),
    'image',image,'mediaAssetId',asset_id,'profilePath',photo_path,'isSynthetic',synthetic,'postVisibility',post_audience);
end;
$$;
revoke all on function public.resolve_beta_message_share(text,uuid) from public,anon,authenticated;

create or replace function public.guard_restricted_post_share_receipt()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' and new.shared_entity_type = 'post' and exists (
    select 1 from public.posts p where p.id = new.shared_entity_id and p.visibility <> 'public'
  ) then
    if new.shared_entity_title is distinct from 'Post' or new.shared_entity_image is not null
      or coalesce(to_jsonb(new)->'shared_entity_meta','null'::jsonb) not in ('null'::jsonb,'{}'::jsonb,'""'::jsonb,'"Disclosed AI test content"'::jsonb) then
      raise exception 'Shared content is not available.' using errcode='22023';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_restricted_post_share_receipt() from public,anon,authenticated;
create trigger messages_restricted_post_reference_guard before insert on public.messages
  for each row execute function public.guard_restricted_post_share_receipt();
create trigger beta_messages_restricted_post_reference_guard before insert on public.beta_synthetic_profile_messages
  for each row execute function public.guard_restricted_post_share_receipt();

notify pgrst, 'reload schema';


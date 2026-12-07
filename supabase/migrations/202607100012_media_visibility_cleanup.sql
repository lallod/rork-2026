-- Clean up active media surfaces when a profile or parent content becomes unavailable.

create or replace function public.cleanup_profile_media_dependents(profile_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_unavailable_public_profile(profile_user_id) then
    return;
  end if;

  update public.profile_photos
  set deleted_at = coalesce(deleted_at, now()),
      status = 'hidden',
      is_primary = false
  where deleted_at is null
    and user_id = profile_user_id;

  update public.profile_verifications
  set deleted_at = coalesce(deleted_at, now()),
      status = 'hidden'
  where deleted_at is null
    and user_id = profile_user_id;

  update public.post_media pm
  set deleted_at = coalesce(pm.deleted_at, now())
  where pm.deleted_at is null
    and (
      exists (
        select 1
        from public.posts p
        where p.id = pm.post_id
          and p.author_id = profile_user_id
      )
      or exists (
        select 1
        from public.media_assets ma
        where ma.id = pm.media_asset_id
          and ma.owner_id = profile_user_id
      )
    );

  delete from public.service_gallery sg
  where exists (
    select 1
    from public.services s
    join public.service_providers sp on sp.id = s.provider_id
    where s.id = sg.service_id
      and sp.owner_id = profile_user_id
  )
  or exists (
    select 1
    from public.media_assets ma
    where ma.id = sg.media_asset_id
      and ma.owner_id = profile_user_id
  );

  update public.media_assets
  set deleted_at = coalesce(deleted_at, now()),
      status = 'hidden'
  where deleted_at is null
    and owner_id = profile_user_id;
end;
$$;

create or replace function public.cleanup_orphan_media_visibility_dependents()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.media_assets ma
  set deleted_at = coalesce(ma.deleted_at, now()),
      status = 'hidden'
  where ma.deleted_at is null
    and ma.status in ('pending', 'approved')
    and not public.is_real_active_profile(ma.owner_id);

  update public.profile_photos pp
  set deleted_at = coalesce(pp.deleted_at, now()),
      status = 'hidden',
      is_primary = false
  where pp.deleted_at is null
    and pp.status in ('pending', 'approved')
    and (
      not public.is_real_active_profile(pp.user_id)
      or (
        pp.media_asset_id is not null
        and not exists (
          select 1
          from public.media_assets ma
          where ma.id = pp.media_asset_id
            and ma.deleted_at is null
            and ma.owner_id = pp.user_id
        )
      )
    );

  update public.profile_verifications pv
  set deleted_at = coalesce(pv.deleted_at, now()),
      status = 'hidden'
  where pv.deleted_at is null
    and pv.status in ('pending', 'approved')
    and (
      not public.is_real_active_profile(pv.user_id)
      or (
        pv.selfie_media_asset_id is not null
        and not exists (
          select 1
          from public.media_assets ma
          where ma.id = pv.selfie_media_asset_id
            and ma.deleted_at is null
            and ma.owner_id = pv.user_id
        )
      )
    );

  update public.post_media pm
  set deleted_at = coalesce(pm.deleted_at, now())
  where pm.deleted_at is null
    and (
      not exists (
        select 1
        from public.posts p
        where p.id = pm.post_id
          and p.deleted_at is null
          and p.status = 'approved'
          and public.is_real_active_profile(p.author_id)
      )
      or (
        pm.media_asset_id is not null
        and not exists (
          select 1
          from public.media_assets ma
          where ma.id = pm.media_asset_id
            and ma.deleted_at is null
            and public.is_real_active_profile(ma.owner_id)
        )
      )
    );

  delete from public.service_gallery sg
  where not public.is_visible_saved_item('service', sg.service_id)
     or (
       sg.media_asset_id is not null
       and not exists (
         select 1
         from public.media_assets ma
         where ma.id = sg.media_asset_id
           and ma.deleted_at is null
           and public.is_real_active_profile(ma.owner_id)
       )
     );
end;
$$;

create or replace function public.cleanup_profile_media_dependents_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.cleanup_profile_media_dependents(new.user_id);
  perform public.cleanup_orphan_media_visibility_dependents();
  return new;
end;
$$;

drop trigger if exists profiles_media_dependents_cleanup on public.profiles;
create trigger profiles_media_dependents_cleanup
after update of status, deleted_at, is_synthetic_user on public.profiles
for each row
when (
  new.deleted_at is not null
  or new.status in ('deleted', 'hidden')
  or coalesce(new.is_synthetic_user, false) = true
)
execute function public.cleanup_profile_media_dependents_trigger();

do $$
declare
  unavailable_profile_id uuid;
begin
  for unavailable_profile_id in
    select user_id
    from public.profiles
    where deleted_at is not null
      or status in ('deleted', 'hidden')
      or coalesce(is_synthetic_user, false) = true
  loop
    perform public.cleanup_profile_media_dependents(unavailable_profile_id);
  end loop;

  perform public.cleanup_orphan_media_visibility_dependents();
end $$;

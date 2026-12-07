-- Clean up active public content when a profile becomes unavailable.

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
        or p.status in ('deleted', 'hidden')
        or coalesce(p.is_synthetic_user, false) = true
      )
  )
$$;

create or replace function public.cleanup_public_content_for_unavailable_profile(profile_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_unavailable_public_profile(profile_user_id) then
    return;
  end if;

  update public.posts
  set deleted_at = coalesce(deleted_at, now()),
      status = 'hidden',
      updated_at = now()
  where deleted_at is null
    and author_id = profile_user_id;

  update public.post_comments pc
  set deleted_at = coalesce(pc.deleted_at, now()),
      status = 'hidden'
  where pc.deleted_at is null
    and (
      pc.author_id = profile_user_id
      or exists (
        select 1
        from public.posts p
        where p.id = pc.post_id
          and p.author_id = profile_user_id
      )
    );

  delete from public.post_reactions pr
  where pr.user_id = profile_user_id
     or exists (
       select 1
       from public.posts p
       where p.id = pr.post_id
         and p.author_id = profile_user_id
     );

  delete from public.post_comment_reactions pcr
  where pcr.user_id = profile_user_id
     or exists (
       select 1
       from public.post_comments pc
       where pc.id = pcr.comment_id
         and pc.author_id = profile_user_id
     )
     or exists (
       select 1
       from public.post_comments pc
       join public.posts p on p.id = pc.post_id
       where pc.id = pcr.comment_id
         and p.author_id = profile_user_id
     );

  delete from public.post_hides ph
  where ph.user_id = profile_user_id
     or exists (
       select 1
       from public.posts p
       where p.id = ph.post_id
         and p.author_id = profile_user_id
     );

  update public.stories
  set deleted_at = coalesce(deleted_at, now()),
      status = 'hidden'
  where deleted_at is null
    and author_id = profile_user_id;

  delete from public.story_reactions sr
  where sr.user_id = profile_user_id
     or exists (
       select 1
       from public.stories s
       where s.id = sr.story_id
         and s.author_id = profile_user_id
     );

  delete from public.story_views sv
  where sv.viewer_id = profile_user_id
     or exists (
       select 1
       from public.stories s
       where s.id = sv.story_id
         and s.author_id = profile_user_id
     );

  update public.questions
  set deleted_at = coalesce(deleted_at, now()),
      status = 'hidden'
  where deleted_at is null
    and author_id = profile_user_id;

  update public.answers a
  set deleted_at = coalesce(a.deleted_at, now()),
      status = 'hidden'
  where a.deleted_at is null
    and (
      a.author_id = profile_user_id
      or exists (
        select 1
        from public.questions q
        where q.id = a.question_id
          and q.author_id = profile_user_id
      )
    );

  update public.events
  set deleted_at = coalesce(deleted_at, now()),
      status = 'hidden',
      updated_at = now()
  where deleted_at is null
    and organizer_id = profile_user_id;

  delete from public.event_rsvps er
  where er.user_id = profile_user_id
     or exists (
       select 1
       from public.events e
       where e.id = er.event_id
         and e.organizer_id = profile_user_id
     );

  update public.service_providers
  set deleted_at = coalesce(deleted_at, now()),
      status = 'hidden',
      updated_at = now()
  where deleted_at is null
    and owner_id = profile_user_id;

  update public.services s
  set deleted_at = coalesce(s.deleted_at, now()),
      status = 'hidden',
      updated_at = now()
  where s.deleted_at is null
    and exists (
      select 1
      from public.service_providers sp
      where sp.id = s.provider_id
        and sp.owner_id = profile_user_id
    );

  update public.service_offerings so
  set deleted_at = coalesce(so.deleted_at, now()),
      status = 'hidden',
      updated_at = now()
  where so.deleted_at is null
    and exists (
      select 1
      from public.service_providers sp
      where sp.id = so.provider_id
        and sp.owner_id = profile_user_id
    );

  update public.service_listings sl
  set status = 'cancelled',
      cancelled_at = coalesce(sl.cancelled_at, now())
  where sl.status in ('draft', 'pending_payment', 'pending_review', 'active')
    and exists (
      select 1
      from public.service_providers sp
      where sp.id = sl.provider_id
        and sp.owner_id = profile_user_id
    );

  update public.service_reviews sr
  set deleted_at = coalesce(sr.deleted_at, now()),
      status = 'hidden'
  where sr.deleted_at is null
    and exists (
      select 1
      from public.services s
      join public.service_providers sp on sp.id = s.provider_id
      where s.id = sr.service_id
        and sp.owner_id = profile_user_id
    );

  delete from public.service_contacts sc
  where exists (
    select 1
    from public.services s
    join public.service_providers sp on sp.id = s.provider_id
    where s.id = sc.service_id
      and sp.owner_id = profile_user_id
  );

  delete from public.saved_items
  where user_id = profile_user_id;
end;
$$;

create or replace function public.cleanup_profile_public_content_dependents()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.cleanup_public_content_for_unavailable_profile(new.user_id);
  return new;
end;
$$;

drop trigger if exists profiles_public_content_dependents_cleanup on public.profiles;
create trigger profiles_public_content_dependents_cleanup
after update of status, deleted_at, is_synthetic_user on public.profiles
for each row
when (
  new.deleted_at is not null
  or new.status in ('deleted', 'hidden')
  or coalesce(new.is_synthetic_user, false) = true
)
execute function public.cleanup_profile_public_content_dependents();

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
    perform public.cleanup_public_content_for_unavailable_profile(unavailable_profile_id);
  end loop;
end $$;

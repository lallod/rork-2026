-- Allow real members to discuss disclosed AI/test posts without placing synthetic
-- identities in the real account graph. Seeded AI comments remain immutable.

create table if not exists public.beta_synthetic_post_comments (
  id uuid primary key default gen_random_uuid(),
  post_activity_id uuid not null references public.beta_synthetic_activities(id) on delete cascade,
  author_id uuid not null references public.profiles(user_id) on delete cascade,
  body text not null check (char_length(trim(body)) between 1 and 1000),
  status public.moderation_status not null default 'approved',
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists beta_synthetic_post_comments_post_idx
  on public.beta_synthetic_post_comments(post_activity_id, created_at)
  where deleted_at is null;

create index if not exists beta_synthetic_post_comments_author_idx
  on public.beta_synthetic_post_comments(author_id, created_at desc)
  where deleted_at is null;

create table if not exists public.beta_synthetic_post_comment_reactions (
  comment_id uuid not null references public.beta_synthetic_post_comments(id) on delete cascade,
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  reaction text not null default 'like' check (reaction = 'like'),
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id)
);

create index if not exists beta_synthetic_post_comment_reactions_user_idx
  on public.beta_synthetic_post_comment_reactions(user_id, created_at desc);

alter table public.beta_synthetic_post_comments enable row level security;
alter table public.beta_synthetic_post_comment_reactions enable row level security;

create or replace function public.beta_synthetic_post_comments(
  post_activity_id_value uuid,
  result_limit integer default 100
)
returns table(comment jsonb)
language sql
stable
security definer
set search_path = public
as $$
  with visible_post as (
    select activity.id
    from public.beta_synthetic_activities activity
    join public.beta_synthetic_activity_settings settings
      on settings.singleton = true and settings.enabled = true
    where auth.uid() is not null
      and activity.id = post_activity_id_value
      and activity.activity_type = 'post'
      and activity.status = 'available'
      and activity.visible_to_users = true
  )
  select jsonb_build_object(
    'id', item.id::text,
    'postId', 'ai:' || item.post_activity_id::text,
    'authorId', item.author_id::text,
    'body', item.body,
    'likes', (
      select count(*)::integer
      from public.beta_synthetic_post_comment_reactions reaction
      where reaction.comment_id = item.id
    ),
    'liked', exists (
      select 1
      from public.beta_synthetic_post_comment_reactions reaction
      where reaction.comment_id = item.id
        and reaction.user_id = auth.uid()
    ),
    'createdAt', item.created_at
  ) as comment
  from public.beta_synthetic_post_comments item
  join visible_post on visible_post.id = item.post_activity_id
  where item.status = 'approved'
    and item.deleted_at is null
    and public.can_view_public_profile(item.author_id)
  order by item.created_at asc, item.id
  limit least(200, greatest(1, coalesce(result_limit, 100)));
$$;

create or replace function public.create_beta_synthetic_post_comment(
  post_activity_id_value uuid,
  body_value text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  clean_body text := trim(coalesce(body_value, ''));
  created_comment public.beta_synthetic_post_comments;
begin
  if current_user_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  perform public.require_real_active_profile(current_user_id, 'Comment author');

  if char_length(clean_body) < 1 or char_length(clean_body) > 1000 then
    raise exception 'Comment must contain between 1 and 1000 characters.' using errcode = '22023';
  end if;

  if not exists (
    select 1
    from public.beta_synthetic_activities activity
    join public.beta_synthetic_activity_settings settings
      on settings.singleton = true and settings.enabled = true
    where activity.id = post_activity_id_value
      and activity.activity_type = 'post'
      and activity.status = 'available'
      and activity.visible_to_users = true
  ) then
    raise exception 'AI test post is not available.' using errcode = '22023';
  end if;

  insert into public.beta_synthetic_post_comments (post_activity_id, author_id, body)
  values (post_activity_id_value, current_user_id, clean_body)
  returning * into created_comment;

  return jsonb_build_object(
    'id', created_comment.id::text,
    'postId', 'ai:' || created_comment.post_activity_id::text,
    'authorId', created_comment.author_id::text,
    'body', created_comment.body,
    'likes', 0,
    'liked', false,
    'createdAt', created_comment.created_at
  );
end;
$$;

create or replace function public.delete_beta_synthetic_post_comment(
  post_activity_id_value uuid,
  comment_id_value uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  affected_rows integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  perform public.require_real_active_profile(auth.uid(), 'Comment author');

  update public.beta_synthetic_post_comments item
  set deleted_at = now()
  where item.id = comment_id_value
    and item.post_activity_id = post_activity_id_value
    and item.author_id = auth.uid()
    and item.deleted_at is null;

  get diagnostics affected_rows = row_count;
  return affected_rows = 1;
end;
$$;

create or replace function public.set_beta_synthetic_post_comment_reaction(
  post_activity_id_value uuid,
  comment_id_value uuid,
  liked_value boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  reaction_count integer;
begin
  if current_user_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  perform public.require_real_active_profile(current_user_id, 'Comment reaction user');

  if not exists (
    select 1
    from public.beta_synthetic_post_comments item
    join public.beta_synthetic_activities activity on activity.id = item.post_activity_id
    join public.beta_synthetic_activity_settings settings
      on settings.singleton = true and settings.enabled = true
    where item.id = comment_id_value
      and item.post_activity_id = post_activity_id_value
      and item.status = 'approved'
      and item.deleted_at is null
      and activity.activity_type = 'post'
      and activity.status = 'available'
      and activity.visible_to_users = true
      and public.can_view_public_profile(item.author_id)
  ) then
    raise exception 'Comment is not available.' using errcode = '22023';
  end if;

  if coalesce(liked_value, false) then
    insert into public.beta_synthetic_post_comment_reactions (comment_id, user_id)
    values (comment_id_value, current_user_id)
    on conflict (comment_id, user_id) do nothing;
  else
    delete from public.beta_synthetic_post_comment_reactions reaction
    where reaction.comment_id = comment_id_value
      and reaction.user_id = current_user_id;
  end if;

  select count(*)::integer
  into reaction_count
  from public.beta_synthetic_post_comment_reactions reaction
  where reaction.comment_id = comment_id_value;

  return jsonb_build_object(
    'liked', coalesce(liked_value, false),
    'likes', reaction_count
  );
end;
$$;

create or replace function public.beta_synthetic_post_comment_counts(
  post_activity_ids uuid[]
)
returns table(post_activity_id uuid, comment_count bigint)
language sql
stable
security definer
set search_path = public
as $$
  select item.post_activity_id, count(*)::bigint as comment_count
  from public.beta_synthetic_post_comments item
  join public.beta_synthetic_activities activity on activity.id = item.post_activity_id
  join public.beta_synthetic_activity_settings settings
    on settings.singleton = true and settings.enabled = true
  where auth.uid() is not null
    and item.post_activity_id = any(coalesce(post_activity_ids, '{}'::uuid[]))
    and item.status = 'approved'
    and item.deleted_at is null
    and activity.activity_type = 'post'
    and activity.status = 'available'
    and activity.visible_to_users = true
    and public.can_view_public_profile(item.author_id)
  group by item.post_activity_id;
$$;

-- Reports and moderation guards should recognize real comments attached to a
-- disclosed AI/test post as ordinary member-authored comments.
create or replace function public.is_visible_moderation_target(report_target_type text, report_target_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when report_target_id is null then false
    when report_target_type in ('profile', 'person', 'user') then exists (
      select 1 from public.profiles p
      where p.user_id = report_target_id and p.deleted_at is null and p.status = 'active'
        and coalesce(p.is_synthetic_user, false) = false
    )
    when report_target_type = 'profile_photo' then exists (
      select 1 from public.profile_photos pp
      where pp.id = report_target_id and pp.deleted_at is null and public.is_real_active_profile(pp.user_id)
    )
    when report_target_type = 'profile_verification' then exists (
      select 1 from public.profile_verifications pv
      where pv.id = report_target_id and pv.deleted_at is null and public.is_real_active_profile(pv.user_id)
    )
    when report_target_type = 'post' then exists (
      select 1 from public.posts p
      where p.id = report_target_id and p.deleted_at is null and p.status = 'approved'
        and public.is_real_active_profile(p.author_id)
    )
    when report_target_type in ('post_comment', 'comment') then (
      exists (
        select 1 from public.post_comments pc
        join public.posts p on p.id = pc.post_id
        where pc.id = report_target_id and pc.deleted_at is null and pc.status = 'approved'
          and p.deleted_at is null and p.status = 'approved'
          and public.is_real_active_profile(pc.author_id) and public.is_real_active_profile(p.author_id)
      )
      or exists (
        select 1 from public.beta_synthetic_post_comments pc
        join public.beta_synthetic_activities activity on activity.id = pc.post_activity_id
        join public.beta_synthetic_activity_settings settings on settings.singleton = true and settings.enabled = true
        where pc.id = report_target_id and pc.deleted_at is null and pc.status = 'approved'
          and activity.activity_type = 'post' and activity.status = 'available' and activity.visible_to_users = true
          and public.is_real_active_profile(pc.author_id)
      )
    )
    when report_target_type = 'story' then exists (
      select 1 from public.stories s
      where s.id = report_target_id and s.deleted_at is null and s.status = 'approved'
        and public.is_real_active_profile(s.author_id)
    )
    when report_target_type = 'question' then exists (
      select 1 from public.questions q
      where q.id = report_target_id and q.deleted_at is null and q.status = 'approved'
        and public.is_real_active_profile(q.author_id)
    )
    when report_target_type = 'answer' then exists (
      select 1 from public.answers a join public.questions q on q.id = a.question_id
      where a.id = report_target_id and a.deleted_at is null and a.status = 'approved'
        and q.deleted_at is null and q.status = 'approved'
        and public.is_real_active_profile(a.author_id) and public.is_real_active_profile(q.author_id)
    )
    when report_target_type = 'event' then exists (
      select 1 from public.events e
      where e.id = report_target_id and e.deleted_at is null and e.status = 'approved'
        and public.is_real_active_profile(e.organizer_id)
    )
    when report_target_type = 'service' then (
      exists (
        select 1 from public.service_providers sp
        where sp.id = report_target_id and sp.deleted_at is null and sp.status = 'approved'
          and public.is_real_active_profile(sp.owner_id)
      )
      or exists (
        select 1 from public.services s join public.service_providers sp on sp.id = s.provider_id
        where s.id = report_target_id and s.deleted_at is null and s.status = 'approved'
          and sp.deleted_at is null and sp.status = 'approved' and public.is_real_active_profile(sp.owner_id)
      )
    )
    when report_target_type = 'service_listing' then exists (
      select 1 from public.service_listings sl join public.service_providers sp on sp.id = sl.provider_id
      where sl.id = report_target_id and sl.status in ('pending_review', 'active')
        and sp.deleted_at is null and sp.status = 'approved' and public.is_real_active_profile(sp.owner_id)
    )
    when report_target_type = 'service_review' then exists (
      select 1 from public.service_reviews sr
      join public.services s on s.id = sr.service_id
      join public.service_providers sp on sp.id = s.provider_id
      where sr.id = report_target_id and sr.deleted_at is null and sr.status = 'approved'
        and s.deleted_at is null and s.status = 'approved' and sp.deleted_at is null and sp.status = 'approved'
        and public.is_real_active_profile(sr.reviewer_id) and public.is_real_active_profile(sp.owner_id)
    )
    when report_target_type = 'conversation' then exists (
      select 1 from public.conversations c
      where c.id = report_target_id and c.deleted_at is null
        and not exists (
          select 1 from public.conversation_members cm
          where cm.conversation_id = c.id and not public.is_real_active_profile(cm.user_id)
        )
    )
    when report_target_type = 'message' then exists (
      select 1 from public.messages m join public.conversations c on c.id = m.conversation_id
      where m.id = report_target_id and m.deleted_at is null and c.deleted_at is null
        and public.is_real_active_profile(m.sender_id)
        and not exists (
          select 1 from public.conversation_members cm
          where cm.conversation_id = c.id and not public.is_real_active_profile(cm.user_id)
        )
    )
    else false
  end
$$;

revoke all on table public.beta_synthetic_post_comments from public, anon, authenticated;
revoke all on table public.beta_synthetic_post_comment_reactions from public, anon, authenticated;
revoke all on function public.beta_synthetic_post_comments(uuid, integer) from public, anon, authenticated;
revoke all on function public.create_beta_synthetic_post_comment(uuid, text) from public, anon, authenticated;
revoke all on function public.delete_beta_synthetic_post_comment(uuid, uuid) from public, anon, authenticated;
revoke all on function public.set_beta_synthetic_post_comment_reaction(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.beta_synthetic_post_comment_counts(uuid[]) from public, anon, authenticated;

grant execute on function public.beta_synthetic_post_comments(uuid, integer) to authenticated;
grant execute on function public.create_beta_synthetic_post_comment(uuid, text) to authenticated;
grant execute on function public.delete_beta_synthetic_post_comment(uuid, uuid) to authenticated;
grant execute on function public.set_beta_synthetic_post_comment_reaction(uuid, uuid, boolean) to authenticated;
grant execute on function public.beta_synthetic_post_comment_counts(uuid[]) to authenticated;

comment on table public.beta_synthetic_post_comments is
  'Real member comments attached to disclosed AI/test posts. Synthetic identities never write to this table.';

-- Let real members interact with clearly disclosed AI/test content while keeping
-- synthetic identities outside auth, profiles, matches and real conversations.

create table if not exists public.beta_synthetic_activity_interactions (
  activity_id uuid not null references public.beta_synthetic_activities(id) on delete cascade,
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  interaction_type text not null check (interaction_type in ('like', 'save', 'hide', 'view', 'rsvp')),
  reaction text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (activity_id, user_id, interaction_type),
  check (reaction is null or char_length(trim(reaction)) between 1 and 24)
);

create index if not exists beta_synthetic_activity_interactions_user_idx
  on public.beta_synthetic_activity_interactions(user_id, interaction_type, updated_at desc);

create index if not exists beta_synthetic_activity_interactions_activity_idx
  on public.beta_synthetic_activity_interactions(activity_id, interaction_type, updated_at desc);

create table if not exists public.beta_synthetic_profile_interactions (
  profile_id uuid not null references public.beta_synthetic_profiles(id) on delete cascade,
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  interaction_type text not null check (interaction_type in ('follow', 'save', 'hide', 'block', 'photo_request', 'pass', 'like', 'superlike')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (profile_id, user_id, interaction_type)
);

create index if not exists beta_synthetic_profile_interactions_user_idx
  on public.beta_synthetic_profile_interactions(user_id, interaction_type, updated_at desc);

create index if not exists beta_synthetic_profile_interactions_profile_idx
  on public.beta_synthetic_profile_interactions(profile_id, interaction_type, updated_at desc);

create table if not exists public.beta_synthetic_question_answers (
  id uuid primary key default gen_random_uuid(),
  question_activity_id uuid not null references public.beta_synthetic_activities(id) on delete cascade,
  author_id uuid not null references public.profiles(user_id) on delete cascade,
  body text not null check (char_length(trim(body)) between 1 and 2000),
  status public.moderation_status not null default 'approved',
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists beta_synthetic_question_answers_question_idx
  on public.beta_synthetic_question_answers(question_activity_id, created_at)
  where deleted_at is null;

create index if not exists beta_synthetic_question_answers_author_idx
  on public.beta_synthetic_question_answers(author_id, created_at desc)
  where deleted_at is null;

create table if not exists public.beta_synthetic_service_reviews (
  id uuid primary key default gen_random_uuid(),
  service_activity_id uuid not null references public.beta_synthetic_activities(id) on delete cascade,
  reviewer_id uuid not null references public.profiles(user_id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  body text not null check (char_length(trim(body)) between 4 and 2000),
  status public.moderation_status not null default 'approved',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (service_activity_id, reviewer_id)
);

create index if not exists beta_synthetic_service_reviews_service_idx
  on public.beta_synthetic_service_reviews(service_activity_id, created_at desc)
  where deleted_at is null;

create table if not exists public.beta_synthetic_service_contacts (
  id uuid primary key default gen_random_uuid(),
  service_activity_id uuid not null references public.beta_synthetic_activities(id) on delete cascade,
  requester_id uuid not null references public.profiles(user_id) on delete cascade,
  service_name text,
  message text,
  status text not null default 'submitted' check (status in ('submitted', 'reviewed', 'closed')),
  created_at timestamptz not null default now(),
  check (service_name is not null or message is not null),
  check (service_name is null or char_length(trim(service_name)) between 1 and 160),
  check (message is null or char_length(trim(message)) between 1 and 2000)
);

create index if not exists beta_synthetic_service_contacts_requester_idx
  on public.beta_synthetic_service_contacts(requester_id, created_at desc);

create index if not exists beta_synthetic_service_contacts_service_idx
  on public.beta_synthetic_service_contacts(service_activity_id, created_at desc);

create table if not exists public.beta_synthetic_profile_messages (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.beta_synthetic_profiles(id) on delete cascade,
  sender_id uuid not null references public.profiles(user_id) on delete cascade,
  body text not null default '' check (char_length(body) <= 4000),
  message_type text not null default 'text' check (message_type in ('text', 'image', 'voice', 'gif')),
  media_asset_id uuid references public.media_assets(id) on delete set null,
  media_uri text,
  source_activity_id uuid references public.beta_synthetic_activities(id) on delete set null,
  shared_entity_type text,
  shared_entity_id uuid,
  shared_entity_title text,
  shared_entity_image text,
  shared_entity_meta text,
  client_message_id uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (sender_id, client_message_id),
  check (char_length(trim(body)) > 0 or media_asset_id is not null or nullif(trim(media_uri), '') is not null)
);

create index if not exists beta_synthetic_profile_messages_thread_idx
  on public.beta_synthetic_profile_messages(sender_id, profile_id, created_at)
  where deleted_at is null;

alter table public.beta_synthetic_activity_interactions enable row level security;
alter table public.beta_synthetic_profile_interactions enable row level security;
alter table public.beta_synthetic_question_answers enable row level security;
alter table public.beta_synthetic_service_reviews enable row level security;
alter table public.beta_synthetic_service_contacts enable row level security;
alter table public.beta_synthetic_profile_messages enable row level security;

create or replace function public.is_visible_beta_synthetic_activity(
  activity_id_value uuid,
  expected_activity_types text[] default null
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.beta_synthetic_activities activity
    join public.beta_synthetic_activity_settings settings
      on settings.singleton = true and settings.enabled = true
    join public.beta_synthetic_profiles actor
      on actor.id = activity.actor_profile_id and actor.status = 'available'
    where auth.uid() is not null
      and activity.id = activity_id_value
      and activity.status = 'available'
      and activity.visible_to_users = true
      and (expected_activity_types is null or activity.activity_type = any(expected_activity_types))
  );
$$;

create or replace function public.is_visible_beta_synthetic_profile(profile_id_value uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.beta_synthetic_profiles profile
    join public.beta_synthetic_pool_settings settings
      on settings.singleton = true and settings.enabled = true
    where auth.uid() is not null
      and profile.id = profile_id_value
      and profile.status = 'available'
      and exists (
        select 1
        from public.synthetic_photo_pool photo
        where photo.identity_key = profile.photo_identity_key
          and photo.image_slot between 0 and 3
          and photo.status = 'available'
          and photo.deleted_at is null
          and nullif(trim(photo.external_url), '') is not null
        group by photo.identity_key
        having count(*) = 4 and count(distinct photo.image_slot) = 4
      )
  );
$$;

create or replace function public.set_beta_synthetic_activity_interaction(
  activity_id_value uuid,
  interaction_type_value text,
  enabled_value boolean,
  reaction_value text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  target_activity_type text;
  clean_interaction text := lower(trim(coalesce(interaction_type_value, '')));
  clean_reaction text := lower(trim(coalesce(reaction_value, 'like')));
  interaction_count integer;
  selected_reaction text;
begin
  if current_user_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  perform public.require_real_active_profile(current_user_id, 'Interaction user');

  select activity.activity_type
  into target_activity_type
  from public.beta_synthetic_activities activity
  where activity.id = activity_id_value
    and public.is_visible_beta_synthetic_activity(activity.id, null);

  if target_activity_type is null then
    raise exception 'AI test content is not available.' using errcode = '22023';
  end if;

  if not (
    (target_activity_type = 'post' and clean_interaction in ('like', 'save', 'hide'))
    or (target_activity_type = 'post_comment' and clean_interaction = 'like')
    or (target_activity_type = 'story' and clean_interaction in ('like', 'view'))
    or (target_activity_type = 'question' and clean_interaction = 'save')
    or (target_activity_type = 'event' and clean_interaction in ('save', 'rsvp'))
    or (target_activity_type = 'service' and clean_interaction = 'save')
  ) then
    raise exception 'This interaction is not supported for the AI test content.' using errcode = '22023';
  end if;

  if clean_interaction = 'like' and clean_reaction not in ('like', 'love', 'laugh', 'wow', 'sad', 'angry') then
    raise exception 'Unsupported reaction.' using errcode = '22023';
  end if;

  if coalesce(enabled_value, false) then
    insert into public.beta_synthetic_activity_interactions (
      activity_id, user_id, interaction_type, reaction, updated_at
    ) values (
      activity_id_value,
      current_user_id,
      clean_interaction,
      case when clean_interaction = 'like' then clean_reaction else null end,
      now()
    )
    on conflict (activity_id, user_id, interaction_type) do update
    set reaction = excluded.reaction,
        updated_at = now();
  else
    delete from public.beta_synthetic_activity_interactions interaction
    where interaction.activity_id = activity_id_value
      and interaction.user_id = current_user_id
      and interaction.interaction_type = clean_interaction;
  end if;

  select count(*)::integer
  into interaction_count
  from public.beta_synthetic_activity_interactions interaction
  where interaction.activity_id = activity_id_value
    and interaction.interaction_type = clean_interaction;

  select interaction.reaction
  into selected_reaction
  from public.beta_synthetic_activity_interactions interaction
  where interaction.activity_id = activity_id_value
    and interaction.user_id = current_user_id
    and interaction.interaction_type = clean_interaction;

  return jsonb_build_object(
    'activityId', 'ai:' || activity_id_value::text,
    'interactionType', clean_interaction,
    'enabled', coalesce(enabled_value, false),
    'count', interaction_count,
    'reaction', selected_reaction
  );
end;
$$;

create or replace function public.beta_synthetic_activity_engagement(activity_ids uuid[])
returns table(
  activity_id uuid,
  liked boolean,
  reaction text,
  like_count bigint,
  reaction_counts jsonb,
  saved boolean,
  hidden boolean,
  viewed boolean,
  rsvp boolean,
  rsvp_count bigint
)
language sql
stable
security definer
set search_path = public
as $$
  select
    activity.id,
    exists (
      select 1 from public.beta_synthetic_activity_interactions own
      where own.activity_id = activity.id and own.user_id = auth.uid() and own.interaction_type = 'like'
    ),
    (
      select own.reaction from public.beta_synthetic_activity_interactions own
      where own.activity_id = activity.id and own.user_id = auth.uid() and own.interaction_type = 'like'
      limit 1
    ),
    (
      select count(*) from public.beta_synthetic_activity_interactions item
      where item.activity_id = activity.id and item.interaction_type = 'like'
    ),
    coalesce((
      select jsonb_object_agg(grouped.reaction, grouped.item_count order by grouped.reaction)
      from (
        select coalesce(item.reaction, 'like') as reaction, count(*)::integer as item_count
        from public.beta_synthetic_activity_interactions item
        where item.activity_id = activity.id and item.interaction_type = 'like'
        group by coalesce(item.reaction, 'like')
      ) grouped
    ), '{}'::jsonb),
    exists (
      select 1 from public.beta_synthetic_activity_interactions own
      where own.activity_id = activity.id and own.user_id = auth.uid() and own.interaction_type = 'save'
    ),
    exists (
      select 1 from public.beta_synthetic_activity_interactions own
      where own.activity_id = activity.id and own.user_id = auth.uid() and own.interaction_type = 'hide'
    ),
    exists (
      select 1 from public.beta_synthetic_activity_interactions own
      where own.activity_id = activity.id and own.user_id = auth.uid() and own.interaction_type = 'view'
    ),
    exists (
      select 1 from public.beta_synthetic_activity_interactions own
      where own.activity_id = activity.id and own.user_id = auth.uid() and own.interaction_type = 'rsvp'
    ),
    (
      select count(*) from public.beta_synthetic_activity_interactions item
      where item.activity_id = activity.id and item.interaction_type = 'rsvp'
    )
  from public.beta_synthetic_activities activity
  where auth.uid() is not null
    and activity.id = any(coalesce(activity_ids, '{}'::uuid[]))
    and public.is_visible_beta_synthetic_activity(activity.id, null);
$$;

create or replace function public.beta_synthetic_user_activity_ids(
  interaction_type_value text,
  activity_type_value text default null
)
returns table(activity_id text)
language sql
stable
security definer
set search_path = public
as $$
  select 'ai:' || interaction.activity_id::text
  from public.beta_synthetic_activity_interactions interaction
  join public.beta_synthetic_activities activity on activity.id = interaction.activity_id
  where auth.uid() is not null
    and interaction.user_id = auth.uid()
    and interaction.interaction_type = lower(trim(interaction_type_value))
    and (activity_type_value is null or activity.activity_type = activity_type_value)
    and public.is_visible_beta_synthetic_activity(activity.id, null)
  order by interaction.updated_at desc;
$$;

create or replace function public.set_beta_synthetic_profile_interaction(
  profile_id_value uuid,
  interaction_type_value text,
  enabled_value boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  clean_interaction text := lower(trim(coalesce(interaction_type_value, '')));
  interaction_count integer;
begin
  if current_user_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  perform public.require_real_active_profile(current_user_id, 'Profile interaction user');

  if not public.is_visible_beta_synthetic_profile(profile_id_value) then
    raise exception 'AI test profile is not available.' using errcode = '22023';
  end if;

  if clean_interaction not in ('follow', 'save', 'hide', 'block', 'photo_request', 'pass', 'like', 'superlike') then
    raise exception 'Unsupported profile interaction.' using errcode = '22023';
  end if;

  if clean_interaction in ('pass', 'like', 'superlike') and coalesce(enabled_value, false) then
    delete from public.beta_synthetic_profile_interactions interaction
    where interaction.profile_id = profile_id_value
      and interaction.user_id = current_user_id
      and interaction.interaction_type in ('pass', 'like', 'superlike');
  end if;

  if coalesce(enabled_value, false) then
    insert into public.beta_synthetic_profile_interactions (
      profile_id, user_id, interaction_type, updated_at
    ) values (
      profile_id_value, current_user_id, clean_interaction, now()
    )
    on conflict (profile_id, user_id, interaction_type) do update
    set updated_at = now();
  else
    delete from public.beta_synthetic_profile_interactions interaction
    where interaction.profile_id = profile_id_value
      and interaction.user_id = current_user_id
      and interaction.interaction_type = clean_interaction;
  end if;

  select count(*)::integer
  into interaction_count
  from public.beta_synthetic_profile_interactions interaction
  where interaction.profile_id = profile_id_value
    and interaction.interaction_type = clean_interaction;

  return jsonb_build_object(
    'profileId', profile_id_value::text,
    'interactionType', clean_interaction,
    'enabled', coalesce(enabled_value, false),
    'count', interaction_count
  );
end;
$$;

create or replace function public.beta_synthetic_profile_engagement(profile_ids uuid[])
returns table(
  profile_id uuid,
  followed boolean,
  saved boolean,
  hidden boolean,
  blocked boolean,
  photo_access_requested boolean,
  dating_action text,
  follower_count bigint
)
language sql
stable
security definer
set search_path = public
as $$
  select
    profile.id,
    exists (
      select 1 from public.beta_synthetic_profile_interactions own
      where own.profile_id = profile.id and own.user_id = auth.uid() and own.interaction_type = 'follow'
    ),
    exists (
      select 1 from public.beta_synthetic_profile_interactions own
      where own.profile_id = profile.id and own.user_id = auth.uid() and own.interaction_type = 'save'
    ),
    exists (
      select 1 from public.beta_synthetic_profile_interactions own
      where own.profile_id = profile.id and own.user_id = auth.uid() and own.interaction_type = 'hide'
    ),
    exists (
      select 1 from public.beta_synthetic_profile_interactions own
      where own.profile_id = profile.id and own.user_id = auth.uid() and own.interaction_type = 'block'
    ),
    exists (
      select 1 from public.beta_synthetic_profile_interactions own
      where own.profile_id = profile.id and own.user_id = auth.uid() and own.interaction_type = 'photo_request'
    ),
    (
      select own.interaction_type
      from public.beta_synthetic_profile_interactions own
      where own.profile_id = profile.id
        and own.user_id = auth.uid()
        and own.interaction_type in ('pass', 'like', 'superlike')
      order by own.updated_at desc
      limit 1
    ),
    (
      select count(*) from public.beta_synthetic_profile_interactions item
      where item.profile_id = profile.id and item.interaction_type = 'follow'
    )
  from public.beta_synthetic_profiles profile
  where auth.uid() is not null
    and profile.id = any(coalesce(profile_ids, '{}'::uuid[]))
    and public.is_visible_beta_synthetic_profile(profile.id);
$$;

create or replace function public.beta_synthetic_user_profile_ids(interaction_type_value text)
returns table(profile_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  select interaction.profile_id
  from public.beta_synthetic_profile_interactions interaction
  where auth.uid() is not null
    and interaction.user_id = auth.uid()
    and interaction.interaction_type = lower(trim(interaction_type_value))
    and public.is_visible_beta_synthetic_profile(interaction.profile_id)
  order by interaction.updated_at desc;
$$;

create or replace function public.beta_synthetic_profile_follower_ids(profile_id_value uuid)
returns table(user_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  select interaction.user_id
  from public.beta_synthetic_profile_interactions interaction
  where auth.uid() is not null
    and interaction.profile_id = profile_id_value
    and interaction.interaction_type = 'follow'
    and public.is_visible_beta_synthetic_profile(interaction.profile_id)
    and public.can_view_public_profile(interaction.user_id)
  order by interaction.updated_at desc;
$$;

create or replace function public.beta_synthetic_dating_actions()
returns table(profile_id uuid, action text, created_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select interaction.profile_id, interaction.interaction_type, interaction.updated_at
  from public.beta_synthetic_profile_interactions interaction
  where auth.uid() is not null
    and interaction.user_id = auth.uid()
    and interaction.interaction_type in ('pass', 'like', 'superlike')
    and public.is_visible_beta_synthetic_profile(interaction.profile_id)
  order by interaction.updated_at desc;
$$;

create or replace function public.beta_synthetic_question_answers(
  question_activity_id_value uuid,
  result_limit integer default 100
)
returns table(answer jsonb)
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', item.id::text,
    'questionId', 'ai:' || item.question_activity_id::text,
    'authorId', item.author_id::text,
    'body', item.body,
    'likes', 0,
    'createdAt', item.created_at,
    'status', 'published'
  )
  from public.beta_synthetic_question_answers item
  where item.question_activity_id = question_activity_id_value
    and item.status = 'approved'
    and item.deleted_at is null
    and public.is_visible_beta_synthetic_activity(item.question_activity_id, array['question'])
    and public.can_view_public_profile(item.author_id)
  order by item.created_at asc, item.id
  limit least(200, greatest(1, coalesce(result_limit, 100)));
$$;

create or replace function public.create_beta_synthetic_question_answer(
  question_activity_id_value uuid,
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
  created_answer public.beta_synthetic_question_answers;
begin
  if current_user_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  perform public.require_real_active_profile(current_user_id, 'Answer author');
  if not public.is_visible_beta_synthetic_activity(question_activity_id_value, array['question']) then
    raise exception 'AI test question is not available.' using errcode = '22023';
  end if;
  if char_length(clean_body) < 1 or char_length(clean_body) > 2000 then
    raise exception 'Answer must contain between 1 and 2000 characters.' using errcode = '22023';
  end if;

  insert into public.beta_synthetic_question_answers (question_activity_id, author_id, body)
  values (question_activity_id_value, current_user_id, clean_body)
  returning * into created_answer;

  return jsonb_build_object(
    'id', created_answer.id::text,
    'questionId', 'ai:' || created_answer.question_activity_id::text,
    'authorId', created_answer.author_id::text,
    'body', created_answer.body,
    'likes', 0,
    'createdAt', created_answer.created_at,
    'status', 'published'
  );
end;
$$;

create or replace function public.beta_synthetic_question_answer_counts(question_activity_ids uuid[])
returns table(question_activity_id uuid, answer_count bigint)
language sql
stable
security definer
set search_path = public
as $$
  select item.question_activity_id, count(*)::bigint
  from public.beta_synthetic_question_answers item
  where auth.uid() is not null
    and item.question_activity_id = any(coalesce(question_activity_ids, '{}'::uuid[]))
    and item.status = 'approved'
    and item.deleted_at is null
    and public.is_visible_beta_synthetic_activity(item.question_activity_id, array['question'])
    and public.can_view_public_profile(item.author_id)
  group by item.question_activity_id;
$$;

create or replace function public.delete_beta_synthetic_question_answer(
  question_activity_id_value uuid,
  answer_id_value uuid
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
  perform public.require_real_active_profile(auth.uid(), 'Answer author');

  update public.beta_synthetic_question_answers item
  set deleted_at = now()
  where item.id = answer_id_value
    and item.question_activity_id = question_activity_id_value
    and item.author_id = auth.uid()
    and item.deleted_at is null;

  get diagnostics affected_rows = row_count;
  return affected_rows = 1;
end;
$$;

create or replace function public.beta_synthetic_service_reviews(
  service_activity_id_value uuid,
  result_limit integer default 100
)
returns table(review jsonb)
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', item.id::text,
    'serviceId', 'ai:' || item.service_activity_id::text,
    'authorId', item.reviewer_id::text,
    'rating', item.rating,
    'body', item.body,
    'createdAt', item.created_at,
    'status', 'published'
  )
  from public.beta_synthetic_service_reviews item
  where item.service_activity_id = service_activity_id_value
    and item.status = 'approved'
    and item.deleted_at is null
    and public.is_visible_beta_synthetic_activity(item.service_activity_id, array['service'])
    and public.can_view_public_profile(item.reviewer_id)
  order by item.created_at desc, item.id
  limit least(200, greatest(1, coalesce(result_limit, 100)));
$$;

create or replace function public.upsert_beta_synthetic_service_review(
  service_activity_id_value uuid,
  body_value text,
  rating_value integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  clean_body text := trim(coalesce(body_value, ''));
  saved_review public.beta_synthetic_service_reviews;
begin
  if current_user_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  perform public.require_real_active_profile(current_user_id, 'Service reviewer');
  if not public.is_visible_beta_synthetic_activity(service_activity_id_value, array['service']) then
    raise exception 'AI test service is not available.' using errcode = '22023';
  end if;
  if coalesce(rating_value, 0) not between 1 and 5 then
    raise exception 'Rating must be between 1 and 5.' using errcode = '22023';
  end if;
  if char_length(clean_body) < 4 or char_length(clean_body) > 2000 then
    raise exception 'Review must contain between 4 and 2000 characters.' using errcode = '22023';
  end if;

  insert into public.beta_synthetic_service_reviews (
    service_activity_id, reviewer_id, rating, body, status, deleted_at, updated_at
  ) values (
    service_activity_id_value, current_user_id, rating_value, clean_body, 'approved', null, now()
  )
  on conflict (service_activity_id, reviewer_id) do update
  set rating = excluded.rating,
      body = excluded.body,
      status = 'approved',
      deleted_at = null,
      updated_at = now()
  returning * into saved_review;

  return jsonb_build_object(
    'id', saved_review.id::text,
    'serviceId', 'ai:' || saved_review.service_activity_id::text,
    'authorId', saved_review.reviewer_id::text,
    'rating', saved_review.rating,
    'body', saved_review.body,
    'createdAt', saved_review.created_at,
    'status', 'published'
  );
end;
$$;

create or replace function public.beta_synthetic_service_review_stats(service_activity_ids uuid[])
returns table(service_activity_id uuid, review_count bigint, rating_average numeric)
language sql
stable
security definer
set search_path = public
as $$
  select item.service_activity_id, count(*)::bigint, round(avg(item.rating)::numeric, 2)
  from public.beta_synthetic_service_reviews item
  where auth.uid() is not null
    and item.service_activity_id = any(coalesce(service_activity_ids, '{}'::uuid[]))
    and item.status = 'approved'
    and item.deleted_at is null
    and public.is_visible_beta_synthetic_activity(item.service_activity_id, array['service'])
    and public.can_view_public_profile(item.reviewer_id)
  group by item.service_activity_id;
$$;

create or replace function public.delete_beta_synthetic_service_review(
  service_activity_id_value uuid,
  review_id_value uuid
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
  perform public.require_real_active_profile(auth.uid(), 'Service reviewer');

  update public.beta_synthetic_service_reviews item
  set deleted_at = now(), updated_at = now()
  where item.id = review_id_value
    and item.service_activity_id = service_activity_id_value
    and item.reviewer_id = auth.uid()
    and item.deleted_at is null;

  get diagnostics affected_rows = row_count;
  return affected_rows = 1;
end;
$$;

create or replace function public.create_beta_synthetic_service_contact(
  service_activity_id_value uuid,
  service_name_value text default null,
  message_value text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  clean_service_name text := nullif(trim(coalesce(service_name_value, '')), '');
  clean_message text := nullif(trim(coalesce(message_value, '')), '');
  created_contact public.beta_synthetic_service_contacts;
begin
  if current_user_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  perform public.require_real_active_profile(current_user_id, 'Service requester');
  if not public.is_visible_beta_synthetic_activity(service_activity_id_value, array['service']) then
    raise exception 'AI test service is not available.' using errcode = '22023';
  end if;
  if clean_service_name is null and clean_message is null then
    raise exception 'Choose a service or write a message.' using errcode = '22023';
  end if;

  insert into public.beta_synthetic_service_contacts (
    service_activity_id, requester_id, service_name, message
  ) values (
    service_activity_id_value, current_user_id, clean_service_name, clean_message
  )
  returning * into created_contact;

  return jsonb_build_object(
    'id', created_contact.id::text,
    'serviceId', 'ai:' || created_contact.service_activity_id::text,
    'status', created_contact.status,
    'createdAt', created_contact.created_at
  );
end;
$$;

create or replace function public.beta_synthetic_profile_messages(
  profile_id_value uuid,
  result_limit integer default 200
)
returns table(message jsonb)
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', item.id::text,
    'conversationId', 'ai-chat:' || item.profile_id::text,
    'senderId', item.sender_id::text,
    'recipientId', item.profile_id::text,
    'text', item.body,
    'createdAt', item.created_at,
    'read', true,
    'type', item.message_type,
    'mediaUri', item.media_uri,
    'mediaAssetId', item.media_asset_id,
    'sharedEntityType', item.shared_entity_type,
    'sharedEntityId', item.shared_entity_id,
    'sharedEntityTitle', item.shared_entity_title,
    'sharedEntityImage', item.shared_entity_image,
    'sharedEntityMeta', item.shared_entity_meta
  )
  from public.beta_synthetic_profile_messages item
  where auth.uid() is not null
    and item.sender_id = auth.uid()
    and item.profile_id = profile_id_value
    and item.deleted_at is null
    and public.is_visible_beta_synthetic_profile(item.profile_id)
  order by item.created_at asc, item.id
  limit least(500, greatest(1, coalesce(result_limit, 200)));
$$;

create or replace function public.send_beta_synthetic_profile_message(
  profile_id_value uuid,
  body_value text,
  message_type_value text default 'text',
  media_asset_id_value uuid default null,
  media_uri_value text default null,
  source_activity_id_value uuid default null,
  shared_entity_type_value text default null,
  shared_entity_id_value uuid default null,
  shared_entity_title_value text default null,
  shared_entity_image_value text default null,
  shared_entity_meta_value text default null,
  client_message_id_value uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  clean_body text := trim(coalesce(body_value, ''));
  clean_message_type text := lower(trim(coalesce(message_type_value, 'text')));
  clean_media_uri text := nullif(trim(coalesce(media_uri_value, '')), '');
  saved_message public.beta_synthetic_profile_messages;
begin
  if current_user_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  perform public.require_real_active_profile(current_user_id, 'Message sender');
  if not public.is_visible_beta_synthetic_profile(profile_id_value) then
    raise exception 'AI test profile is not available.' using errcode = '22023';
  end if;
  if clean_message_type not in ('text', 'image', 'voice', 'gif') then
    raise exception 'Unsupported message type.' using errcode = '22023';
  end if;
  if char_length(clean_body) > 4000 then
    raise exception 'Message is too long.' using errcode = '22023';
  end if;
  if clean_body = '' and media_asset_id_value is null and clean_media_uri is null then
    raise exception 'Message cannot be empty.' using errcode = '22023';
  end if;
  if source_activity_id_value is not null and not exists (
    select 1
    from public.beta_synthetic_activities activity
    where activity.id = source_activity_id_value
      and activity.actor_profile_id = profile_id_value
      and public.is_visible_beta_synthetic_activity(activity.id, null)
  ) then
    raise exception 'AI test source content is not available.' using errcode = '22023';
  end if;
  if media_asset_id_value is not null and not exists (
    select 1 from public.media_assets asset
    where asset.id = media_asset_id_value
      and asset.owner_id = current_user_id
      and asset.deleted_at is null
  ) then
    raise exception 'Message media is not available.' using errcode = '22023';
  end if;

  insert into public.beta_synthetic_profile_messages (
    profile_id,
    sender_id,
    body,
    message_type,
    media_asset_id,
    media_uri,
    source_activity_id,
    shared_entity_type,
    shared_entity_id,
    shared_entity_title,
    shared_entity_image,
    shared_entity_meta,
    client_message_id
  ) values (
    profile_id_value,
    current_user_id,
    clean_body,
    clean_message_type,
    media_asset_id_value,
    clean_media_uri,
    source_activity_id_value,
    nullif(trim(coalesce(shared_entity_type_value, '')), ''),
    shared_entity_id_value,
    nullif(trim(coalesce(shared_entity_title_value, '')), ''),
    nullif(trim(coalesce(shared_entity_image_value, '')), ''),
    nullif(trim(coalesce(shared_entity_meta_value, '')), ''),
    coalesce(client_message_id_value, gen_random_uuid())
  )
  on conflict (sender_id, client_message_id) do update
  set body = public.beta_synthetic_profile_messages.body
  returning * into saved_message;

  return jsonb_build_object(
    'id', saved_message.id::text,
    'conversationId', 'ai-chat:' || saved_message.profile_id::text,
    'senderId', saved_message.sender_id::text,
    'recipientId', saved_message.profile_id::text,
    'text', saved_message.body,
    'createdAt', saved_message.created_at,
    'read', true,
    'type', saved_message.message_type,
    'mediaUri', saved_message.media_uri,
    'mediaAssetId', saved_message.media_asset_id,
    'sharedEntityType', saved_message.shared_entity_type,
    'sharedEntityId', saved_message.shared_entity_id,
    'sharedEntityTitle', saved_message.shared_entity_title,
    'sharedEntityImage', saved_message.shared_entity_image,
    'sharedEntityMeta', saved_message.shared_entity_meta
  );
end;
$$;

create or replace function public.beta_synthetic_conversations()
returns table(conversation jsonb)
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', 'ai-chat:' || profile.id::text,
    'userId', profile.id::text,
    'userName', profile.display_name || ' · AI test',
    'userAvatar', coalesce(photo.external_url, ''),
    'lastMessage', latest.body,
    'lastMessageTime', latest.created_at,
    'unreadCount', 0,
    'online', false,
    'isTyping', false,
    'muted', false,
    'verified', false
  )
  from public.beta_synthetic_profiles profile
  join lateral (
    select item.body, item.created_at
    from public.beta_synthetic_profile_messages item
    where item.sender_id = auth.uid()
      and item.profile_id = profile.id
      and item.deleted_at is null
    order by item.created_at desc, item.id desc
    limit 1
  ) latest on true
  left join lateral (
    select pool.external_url
    from public.synthetic_photo_pool pool
    where pool.identity_key = profile.photo_identity_key
      and pool.image_slot = 0
      and pool.status = 'available'
      and pool.deleted_at is null
    limit 1
  ) photo on true
  where auth.uid() is not null
    and public.is_visible_beta_synthetic_profile(profile.id)
  order by latest.created_at desc;
$$;

create or replace function public.beta_synthetic_saved_items(result_limit integer default 100)
returns table(item jsonb)
language sql
stable
security definer
set search_path = public
as $$
  with saved_activity as (
    select
      interaction.updated_at as saved_at,
      activity.activity_type as entity_type,
      'ai:' || activity.id::text as entity_id,
      case activity.activity_type
        when 'post' then coalesce(nullif(activity.payload->>'caption', ''), nullif(activity.payload->>'body', ''), 'AI test post')
        when 'question' then coalesce(nullif(activity.payload->>'title', ''), 'AI test question')
        when 'event' then coalesce(nullif(activity.payload->>'title', ''), 'AI test event')
        when 'service' then coalesce(nullif(activity.payload->>'businessName', ''), 'AI test service')
        else 'AI test content'
      end as entity_title,
      case activity.activity_type
        when 'event' then coalesce(nullif(activity.payload->>'location', ''), 'AI test event')
        when 'service' then coalesce(nullif(activity.payload->>'location', ''), nullif(activity.payload->>'category', ''), 'AI test service')
        when 'question' then 'AI test Q&A'
        else 'AI test post'
      end as entity_meta,
      case activity.activity_type
        when 'post' then '/post-detail'
        when 'event' then '/event-detail'
        when 'service' then '/service-profile'
        else null
      end as route
    from public.beta_synthetic_activity_interactions interaction
    join public.beta_synthetic_activities activity on activity.id = interaction.activity_id
    where interaction.user_id = auth.uid()
      and interaction.interaction_type = 'save'
      and activity.activity_type in ('post', 'question', 'event', 'service')
      and public.is_visible_beta_synthetic_activity(activity.id, null)
  ), saved_profile as (
    select
      interaction.updated_at as saved_at,
      'profile'::text as entity_type,
      profile.id::text as entity_id,
      profile.display_name || ' · AI test' as entity_title,
      concat_ws(', ', nullif(profile.city, ''), nullif(profile.country, '')) as entity_meta,
      '/user-profile'::text as route
    from public.beta_synthetic_profile_interactions interaction
    join public.beta_synthetic_profiles profile on profile.id = interaction.profile_id
    where interaction.user_id = auth.uid()
      and interaction.interaction_type = 'save'
      and public.is_visible_beta_synthetic_profile(profile.id)
  ), combined as (
    select * from saved_activity
    union all
    select * from saved_profile
  )
  select jsonb_build_object(
    'id', combined.entity_type || ':' || combined.entity_id,
    'entityType', combined.entity_type,
    'entityId', combined.entity_id,
    'createdAt', combined.saved_at,
    'entityTitle', left(combined.entity_title, 180),
    'entityMeta', left(coalesce(combined.entity_meta, combined.entity_type), 180),
    'route', combined.route
  )
  from combined
  where auth.uid() is not null
  order by combined.saved_at desc
  limit least(200, greatest(1, coalesce(result_limit, 100)));
$$;

-- Keep the existing real-member moderation surface and add every disclosed
-- AI/test object that members can now interact with.
create or replace function public.is_visible_moderation_target(report_target_type text, report_target_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when report_target_id is null then false
    when report_target_type in ('profile', 'person', 'user') then (
      exists (
        select 1 from public.profiles p
        where p.user_id = report_target_id and p.deleted_at is null and p.status = 'active'
          and coalesce(p.is_synthetic_user, false) = false
      )
      or public.is_visible_beta_synthetic_profile(report_target_id)
    )
    when report_target_type = 'profile_photo' then exists (
      select 1 from public.profile_photos pp
      where pp.id = report_target_id and pp.deleted_at is null and public.is_real_active_profile(pp.user_id)
    )
    when report_target_type = 'profile_verification' then exists (
      select 1 from public.profile_verifications pv
      where pv.id = report_target_id and pv.deleted_at is null and public.is_real_active_profile(pv.user_id)
    )
    when report_target_type = 'post' then (
      exists (
        select 1 from public.posts p
        where p.id = report_target_id and p.deleted_at is null and p.status = 'approved'
          and public.is_real_active_profile(p.author_id)
      )
      or public.is_visible_beta_synthetic_activity(report_target_id, array['post'])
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
        where pc.id = report_target_id and pc.deleted_at is null and pc.status = 'approved'
          and public.is_real_active_profile(pc.author_id)
          and public.is_visible_beta_synthetic_activity(pc.post_activity_id, array['post'])
      )
      or public.is_visible_beta_synthetic_activity(report_target_id, array['post_comment'])
    )
    when report_target_type = 'story' then (
      exists (
        select 1 from public.stories s
        where s.id = report_target_id and s.deleted_at is null and s.status = 'approved'
          and public.is_real_active_profile(s.author_id)
      )
      or public.is_visible_beta_synthetic_activity(report_target_id, array['story'])
    )
    when report_target_type = 'question' then (
      exists (
        select 1 from public.questions q
        where q.id = report_target_id and q.deleted_at is null and q.status = 'approved'
          and public.is_real_active_profile(q.author_id)
      )
      or public.is_visible_beta_synthetic_activity(report_target_id, array['question'])
    )
    when report_target_type = 'answer' then (
      exists (
        select 1 from public.answers a join public.questions q on q.id = a.question_id
        where a.id = report_target_id and a.deleted_at is null and a.status = 'approved'
          and q.deleted_at is null and q.status = 'approved'
          and public.is_real_active_profile(a.author_id) and public.is_real_active_profile(q.author_id)
      )
      or exists (
        select 1 from public.beta_synthetic_question_answers answer
        where answer.id = report_target_id and answer.deleted_at is null and answer.status = 'approved'
          and public.is_real_active_profile(answer.author_id)
          and public.is_visible_beta_synthetic_activity(answer.question_activity_id, array['question'])
      )
      or public.is_visible_beta_synthetic_activity(report_target_id, array['answer'])
    )
    when report_target_type = 'event' then (
      exists (
        select 1 from public.events e
        where e.id = report_target_id and e.deleted_at is null and e.status = 'approved'
          and public.is_real_active_profile(e.organizer_id)
      )
      or public.is_visible_beta_synthetic_activity(report_target_id, array['event'])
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
      or public.is_visible_beta_synthetic_activity(report_target_id, array['service'])
    )
    when report_target_type = 'service_listing' then exists (
      select 1 from public.service_listings sl join public.service_providers sp on sp.id = sl.provider_id
      where sl.id = report_target_id and sl.status in ('pending_review', 'active')
        and sp.deleted_at is null and sp.status = 'approved' and public.is_real_active_profile(sp.owner_id)
    )
    when report_target_type = 'service_review' then (
      exists (
        select 1 from public.service_reviews sr
        join public.services s on s.id = sr.service_id
        join public.service_providers sp on sp.id = s.provider_id
        where sr.id = report_target_id and sr.deleted_at is null and sr.status = 'approved'
          and s.deleted_at is null and s.status = 'approved' and sp.deleted_at is null and sp.status = 'approved'
          and public.is_real_active_profile(sr.reviewer_id) and public.is_real_active_profile(sp.owner_id)
      )
      or exists (
        select 1 from public.beta_synthetic_service_reviews review
        where review.id = report_target_id and review.deleted_at is null and review.status = 'approved'
          and public.is_real_active_profile(review.reviewer_id)
          and public.is_visible_beta_synthetic_activity(review.service_activity_id, array['service'])
      )
      or public.is_visible_beta_synthetic_activity(report_target_id, array['service_review'])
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

revoke all on table public.beta_synthetic_activity_interactions from public, anon, authenticated;
revoke all on table public.beta_synthetic_profile_interactions from public, anon, authenticated;
revoke all on table public.beta_synthetic_question_answers from public, anon, authenticated;
revoke all on table public.beta_synthetic_service_reviews from public, anon, authenticated;
revoke all on table public.beta_synthetic_service_contacts from public, anon, authenticated;
revoke all on table public.beta_synthetic_profile_messages from public, anon, authenticated;

revoke all on function public.is_visible_beta_synthetic_activity(uuid, text[]) from public, anon, authenticated;
revoke all on function public.is_visible_beta_synthetic_profile(uuid) from public, anon, authenticated;
revoke all on function public.set_beta_synthetic_activity_interaction(uuid, text, boolean, text) from public, anon, authenticated;
revoke all on function public.beta_synthetic_activity_engagement(uuid[]) from public, anon, authenticated;
revoke all on function public.beta_synthetic_user_activity_ids(text, text) from public, anon, authenticated;
revoke all on function public.set_beta_synthetic_profile_interaction(uuid, text, boolean) from public, anon, authenticated;
revoke all on function public.beta_synthetic_profile_engagement(uuid[]) from public, anon, authenticated;
revoke all on function public.beta_synthetic_user_profile_ids(text) from public, anon, authenticated;
revoke all on function public.beta_synthetic_profile_follower_ids(uuid) from public, anon, authenticated;
revoke all on function public.beta_synthetic_dating_actions() from public, anon, authenticated;
revoke all on function public.beta_synthetic_question_answers(uuid, integer) from public, anon, authenticated;
revoke all on function public.create_beta_synthetic_question_answer(uuid, text) from public, anon, authenticated;
revoke all on function public.beta_synthetic_question_answer_counts(uuid[]) from public, anon, authenticated;
revoke all on function public.delete_beta_synthetic_question_answer(uuid, uuid) from public, anon, authenticated;
revoke all on function public.beta_synthetic_service_reviews(uuid, integer) from public, anon, authenticated;
revoke all on function public.upsert_beta_synthetic_service_review(uuid, text, integer) from public, anon, authenticated;
revoke all on function public.beta_synthetic_service_review_stats(uuid[]) from public, anon, authenticated;
revoke all on function public.delete_beta_synthetic_service_review(uuid, uuid) from public, anon, authenticated;
revoke all on function public.create_beta_synthetic_service_contact(uuid, text, text) from public, anon, authenticated;
revoke all on function public.beta_synthetic_profile_messages(uuid, integer) from public, anon, authenticated;
revoke all on function public.send_beta_synthetic_profile_message(uuid, text, text, uuid, text, uuid, text, uuid, text, text, text, uuid) from public, anon, authenticated;
revoke all on function public.beta_synthetic_conversations() from public, anon, authenticated;
revoke all on function public.beta_synthetic_saved_items(integer) from public, anon, authenticated;

grant execute on function public.set_beta_synthetic_activity_interaction(uuid, text, boolean, text) to authenticated;
grant execute on function public.beta_synthetic_activity_engagement(uuid[]) to authenticated;
grant execute on function public.beta_synthetic_user_activity_ids(text, text) to authenticated;
grant execute on function public.set_beta_synthetic_profile_interaction(uuid, text, boolean) to authenticated;
grant execute on function public.beta_synthetic_profile_engagement(uuid[]) to authenticated;
grant execute on function public.beta_synthetic_user_profile_ids(text) to authenticated;
grant execute on function public.beta_synthetic_profile_follower_ids(uuid) to authenticated;
grant execute on function public.beta_synthetic_dating_actions() to authenticated;
grant execute on function public.beta_synthetic_question_answers(uuid, integer) to authenticated;
grant execute on function public.create_beta_synthetic_question_answer(uuid, text) to authenticated;
grant execute on function public.beta_synthetic_question_answer_counts(uuid[]) to authenticated;
grant execute on function public.delete_beta_synthetic_question_answer(uuid, uuid) to authenticated;
grant execute on function public.beta_synthetic_service_reviews(uuid, integer) to authenticated;
grant execute on function public.upsert_beta_synthetic_service_review(uuid, text, integer) to authenticated;
grant execute on function public.beta_synthetic_service_review_stats(uuid[]) to authenticated;
grant execute on function public.delete_beta_synthetic_service_review(uuid, uuid) to authenticated;
grant execute on function public.create_beta_synthetic_service_contact(uuid, text, text) to authenticated;
grant execute on function public.beta_synthetic_profile_messages(uuid, integer) to authenticated;
grant execute on function public.send_beta_synthetic_profile_message(uuid, text, text, uuid, text, uuid, text, uuid, text, text, text, uuid) to authenticated;
grant execute on function public.beta_synthetic_conversations() to authenticated;
grant execute on function public.beta_synthetic_saved_items(integer) to authenticated;

comment on table public.beta_synthetic_activity_interactions is
  'Real member reactions, saves, views, hides and RSVPs on disclosed AI/test activity.';
comment on table public.beta_synthetic_profile_interactions is
  'Real member follows, saves, safety preferences, one-way photo requests and test swipes on disclosed AI/test profiles.';
comment on table public.beta_synthetic_profile_messages is
  'One-way member-authored test messages. Synthetic identities never send or receive authenticated messages.';

-- Apply parent visibility to AI child reads; preserve signatures, grants and writes.
CREATE OR REPLACE FUNCTION public.beta_synthetic_public_activities(activity_type_value text DEFAULT NULL::text, parent_activity_id_value uuid DEFAULT NULL::uuid, activity_id_value uuid DEFAULT NULL::uuid, result_limit integer DEFAULT 100)
 RETURNS TABLE(activity jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with settings as (
    select disclosure, least(max_items_per_surface, greatest(1, coalesce(result_limit, max_items_per_surface))) as row_limit
    from public.beta_synthetic_activity_settings
    where singleton = true and enabled = true and auth.uid() is not null
  ), visible as (
    select item.*, actor.display_name, actor.photo_identity_key, actor.gender, actor.city, actor.country,
           photo.external_url as actor_avatar
    from public.beta_synthetic_activities item
    join public.beta_synthetic_profiles actor on actor.id = item.actor_profile_id and actor.status = 'available'
    cross join settings
    left join lateral (
      select pool.external_url
      from public.synthetic_photo_pool pool
      where pool.identity_key = actor.photo_identity_key
        and pool.presentation_gender = actor.gender
        and pool.image_slot = 0
        and pool.status = 'available'
        and pool.deleted_at is null
      limit 1
    ) photo on true
    where item.status = 'available'
      and item.visible_to_users = true
      and (
        item.activity_type not in ('post_comment', 'answer', 'service_review')
        or public.is_visible_beta_synthetic_activity(item.parent_activity_id,
          case item.activity_type
            when 'post_comment' then array['post']
            when 'answer' then array['question']
            else array['service']
          end)
      )
      and item.activity_type in ('post', 'post_comment', 'story', 'question', 'answer', 'event', 'service', 'service_review')
      and (activity_type_value is null or item.activity_type = activity_type_value)
      and (parent_activity_id_value is null or item.parent_activity_id = parent_activity_id_value)
      and (activity_id_value is null or item.id = activity_id_value)
    order by item.occurred_at desc, item.id
    limit (select row_limit from settings)
  )
  select
    visible.payload || jsonb_build_object(
      'id', 'ai:' || visible.id::text,
      'parentId', case when visible.parent_activity_id is null then null else 'ai:' || visible.parent_activity_id::text end,
      'activityType', visible.activity_type,
      'occurredAt', visible.occurred_at,
      'isSynthetic', true,
      'syntheticDisclosure', settings.disclosure,
      'actor', jsonb_build_object(
        'id', visible.actor_profile_id::text,
        'name', visible.display_name,
        'avatar', coalesce(visible.actor_avatar, ''),
        'gender', visible.gender,
        'city', visible.city,
        'country', visible.country,
        'isSynthetic', true,
        'syntheticDisclosure', settings.disclosure
      )
    ) as activity
  from visible
  cross join settings;
$function$;

CREATE OR REPLACE FUNCTION public.beta_synthetic_activity_engagement(activity_ids uuid[])
 RETURNS TABLE(activity_id uuid, liked boolean, reaction text, like_count bigint, reaction_counts jsonb, saved boolean, hidden boolean, viewed boolean, rsvp boolean, rsvp_count bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    and public.is_visible_beta_synthetic_activity(activity.id, null)
    and (
      activity.activity_type not in ('post_comment', 'answer', 'service_review')
      or public.is_visible_beta_synthetic_activity(activity.parent_activity_id,
        case activity.activity_type
          when 'post_comment' then array['post']
          when 'answer' then array['question']
          else array['service']
        end)
    );
$function$;

CREATE OR REPLACE FUNCTION public.beta_synthetic_user_activity_ids(interaction_type_value text, activity_type_value text DEFAULT NULL::text)
 RETURNS TABLE(activity_id text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select 'ai:' || interaction.activity_id::text
  from public.beta_synthetic_activity_interactions interaction
  join public.beta_synthetic_activities activity on activity.id = interaction.activity_id
  where auth.uid() is not null
    and interaction.user_id = auth.uid()
    and interaction.interaction_type = lower(trim(interaction_type_value))
    and (activity_type_value is null or activity.activity_type = activity_type_value)
    and public.is_visible_beta_synthetic_activity(activity.id, null)
    and (
      activity.activity_type not in ('post_comment', 'answer', 'service_review')
      or public.is_visible_beta_synthetic_activity(activity.parent_activity_id,
        case activity.activity_type
          when 'post_comment' then array['post']
          when 'answer' then array['question']
          else array['service']
        end)
    )
  order by interaction.updated_at desc;
$function$;

CREATE OR REPLACE FUNCTION public.beta_synthetic_post_comments(post_activity_id_value uuid, result_limit integer DEFAULT 100)
 RETURNS TABLE(comment jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
      and public.is_visible_beta_synthetic_activity(activity.id, array['post'])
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
$function$;

CREATE OR REPLACE FUNCTION public.beta_synthetic_post_comment_counts(post_activity_ids uuid[])
 RETURNS TABLE(post_activity_id uuid, comment_count bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    and public.is_visible_beta_synthetic_activity(activity.id, array['post'])
    and public.can_view_public_profile(item.author_id)
  group by item.post_activity_id;
$function$;

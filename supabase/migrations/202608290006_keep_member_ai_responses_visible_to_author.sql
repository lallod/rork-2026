-- A member may keep their profile private while actively answering or reviewing.
-- Keep those writes visible to their author without weakening public profile privacy.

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
    and (item.author_id = auth.uid() or public.can_view_public_profile(item.author_id))
  order by item.created_at asc, item.id
  limit least(200, greatest(1, coalesce(result_limit, 100)));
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
    and (item.author_id = auth.uid() or public.can_view_public_profile(item.author_id))
  group by item.question_activity_id;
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
    and (item.reviewer_id = auth.uid() or public.can_view_public_profile(item.reviewer_id))
  order by item.created_at desc, item.id
  limit least(200, greatest(1, coalesce(result_limit, 100)));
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
    and (item.reviewer_id = auth.uid() or public.can_view_public_profile(item.reviewer_id))
  group by item.service_activity_id;
$$;

revoke all on function public.beta_synthetic_question_answers(uuid, integer) from public, anon, authenticated;
revoke all on function public.beta_synthetic_question_answer_counts(uuid[]) from public, anon, authenticated;
revoke all on function public.beta_synthetic_service_reviews(uuid, integer) from public, anon, authenticated;
revoke all on function public.beta_synthetic_service_review_stats(uuid[]) from public, anon, authenticated;

grant execute on function public.beta_synthetic_question_answers(uuid, integer) to authenticated;
grant execute on function public.beta_synthetic_question_answer_counts(uuid[]) to authenticated;
grant execute on function public.beta_synthetic_service_reviews(uuid, integer) to authenticated;
grant execute on function public.beta_synthetic_service_review_stats(uuid[]) to authenticated;

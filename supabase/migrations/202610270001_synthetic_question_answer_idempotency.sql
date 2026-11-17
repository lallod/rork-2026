-- Keep the two-argument contract for installed clients. New clients must supply
-- an attempt ID and must not fall back to the non-idempotent overload.
create or replace function public.create_beta_synthetic_question_answer(
  question_activity_id_value uuid,
  body_value text,
  client_action_id_value uuid
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  current_user_id uuid := auth.uid();
  clean_body text := trim(coalesce(body_value, ''));
  created_answer public.beta_synthetic_question_answers;
begin
  if current_user_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  perform public.require_real_active_profile(current_user_id, 'Answer author');
  if client_action_id_value is null then
    raise exception 'Answer attempt ID is required.' using errcode = '22023';
  end if;
  if char_length(clean_body) < 1 or char_length(clean_body) > 2000 then
    raise exception 'Answer must contain between 1 and 2000 characters.' using errcode = '22023';
  end if;
  if not public.is_visible_beta_synthetic_activity(question_activity_id_value, array['question']) then
    raise exception 'AI test question is not available.' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.beta_synthetic_activities target_activity
    join public.beta_synthetic_profile_interactions own_block
      on own_block.profile_id = target_activity.actor_profile_id
      and own_block.user_id = current_user_id
      and own_block.interaction_type = 'block'
    where target_activity.id = question_activity_id_value
  ) then
    raise exception 'AI test question is not available.' using errcode = '42501';
  end if;

  insert into public.beta_synthetic_question_answers (id, question_activity_id, author_id, body)
  values (client_action_id_value, question_activity_id_value, current_user_id, clean_body)
  on conflict (id) do nothing;

  -- A retry may only confirm an unchanged, still-existing answer by the same member.
  -- Conflicts never update another answer or resurrect a deleted one.
  select answer.* into created_answer
  from public.beta_synthetic_question_answers answer
  where answer.id = client_action_id_value
    and answer.question_activity_id = question_activity_id_value
    and answer.author_id = current_user_id
    and answer.body = clean_body
    and answer.status = 'approved'
    and answer.deleted_at is null;
  if not found then
    raise exception 'Answer attempt cannot be reused.' using errcode = '22023';
  end if;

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
$function$;

revoke all on function public.create_beta_synthetic_question_answer(uuid, text, uuid) from public, anon;
grant execute on function public.create_beta_synthetic_question_answer(uuid, text, uuid) to authenticated;

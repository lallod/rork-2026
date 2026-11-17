-- Inactive B01 candidate. Requires persistence.sql; do not deploy independently.
begin;

create function public.member_translation_question(question_id_value uuid)
returns table(id uuid, title text, body text, author_id uuid, is_anonymous boolean, created_at timestamptz)
language plpgsql security definer set search_path = pg_catalog
set statement_timeout = '10s' set lock_timeout = '3s' as $$
declare
  viewer uuid := translation_private.require_member_identity();
  policy translation_private.policy%rowtype;
begin
  select p.* into policy from translation_private.policy p where p.singleton for share;
  if not found or not policy.enabled or not policy.member_processing_approved
    or not policy.language_quality_approved or question_id_value is null then return; end if;
  if not translation_private.member_eligible(viewer) then return; end if;
  perform 1 from translation_private.consents c where c.member_id = viewer and c.policy_version = policy.version
    and c.granted and c.revoked_at is null for share;
  if not found then return; end if;
  return query select q.id, q.title, q.body,
      case when coalesce(q.is_anonymous, false) then null::uuid else q.author_id end,
      coalesce(q.is_anonymous, false), q.created_at
    from public.questions q
    where q.id = question_id_value and q.status = 'approved' and q.deleted_at is null and q.visibility = 'public'
      and public.is_real_active_profile(q.author_id) and public.can_view_public_profile(q.author_id)
      and not public.has_block_between(viewer, q.author_id);
end;
$$;

create function public.member_translation_answer(answer_id_value uuid)
returns table(id uuid, body text, author_id uuid, question_id uuid, created_at timestamptz,
  parent_author_id uuid, parent_is_anonymous boolean, parent_created_at timestamptz)
language plpgsql security definer set search_path = pg_catalog
set statement_timeout = '10s' set lock_timeout = '3s' as $$
declare
  viewer uuid := translation_private.require_member_identity();
  policy translation_private.policy%rowtype;
begin
  select p.* into policy from translation_private.policy p where p.singleton for share;
  if not found or not policy.enabled or not policy.member_processing_approved
    or not policy.language_quality_approved or answer_id_value is null then return; end if;
  if not translation_private.member_eligible(viewer) then return; end if;
  perform 1 from translation_private.consents c where c.member_id = viewer and c.policy_version = policy.version
    and c.granted and c.revoked_at is null for share;
  if not found then return; end if;
  return query select a.id, a.body, a.author_id, a.question_id, a.created_at,
      case when coalesce(q.is_anonymous, false) then null::uuid else q.author_id end,
      coalesce(q.is_anonymous, false), q.created_at
    from public.answers a join public.questions q on q.id = a.question_id
    where a.id = answer_id_value and a.status = 'approved' and a.deleted_at is null
      and q.status = 'approved' and q.deleted_at is null and q.visibility = 'public'
      and public.is_real_active_profile(a.author_id) and public.can_view_public_profile(a.author_id)
      and public.is_real_active_profile(q.author_id) and public.can_view_public_profile(q.author_id)
      and not public.has_block_between(viewer, a.author_id) and not public.has_block_between(viewer, q.author_id);
end;
$$;

create function public.member_translation_ai_question_answer(answer_id_value uuid)
returns table(id uuid, body text, author_id uuid, question_activity_id uuid, created_at timestamptz,
  parent_actor_id uuid, parent_occurred_at timestamptz, parent_disclosure text)
language plpgsql security definer set search_path = pg_catalog
set statement_timeout = '10s' set lock_timeout = '3s' as $$
declare
  viewer uuid := translation_private.require_member_identity();
  policy translation_private.policy%rowtype;
begin
  select p.* into policy from translation_private.policy p where p.singleton for share;
  if not found or not policy.enabled or not policy.member_processing_approved
    or not policy.language_quality_approved or answer_id_value is null then return; end if;
  if not translation_private.member_eligible(viewer) then return; end if;
  perform 1 from translation_private.consents c where c.member_id = viewer and c.policy_version = policy.version
    and c.granted and c.revoked_at is null for share;
  if not found then return; end if;
  return query select a.id, a.body, a.author_id, a.question_activity_id, a.created_at,
      parent.actor_profile_id, parent.occurred_at, settings.disclosure
    from public.beta_synthetic_question_answers a
    join public.beta_synthetic_activities parent on parent.id = a.question_activity_id
    join public.beta_synthetic_activity_settings settings on settings.singleton and settings.enabled
    where a.id = answer_id_value and a.status = 'approved' and a.deleted_at is null
      and char_length(btrim(a.body)) between 4 and 2000
      and public.is_real_active_profile(a.author_id) and public.can_view_public_profile(a.author_id)
      and not public.has_block_between(viewer, a.author_id)
      and parent.activity_type = 'question' and parent.parent_activity_id is null
      and public.is_visible_beta_synthetic_activity(parent.id, array['question'])
      and not exists (select 1 from public.beta_synthetic_profile_interactions excluded
        where excluded.profile_id = parent.actor_profile_id and excluded.user_id = viewer and excluded.interaction_type in ('hide', 'block'))
      and not exists (select 1 from public.beta_synthetic_activity_interactions hidden
        where hidden.activity_id = parent.id and hidden.user_id = viewer and hidden.interaction_type = 'hide');
end;
$$;

revoke all on function public.member_translation_question(uuid) from public, anon, authenticated, service_role;
revoke all on function public.member_translation_answer(uuid) from public, anon, authenticated, service_role;
revoke all on function public.member_translation_ai_question_answer(uuid) from public, anon, authenticated, service_role;
grant execute on function public.member_translation_question(uuid) to authenticated;
grant execute on function public.member_translation_answer(uuid) to authenticated;
grant execute on function public.member_translation_ai_question_answer(uuid) to authenticated;

commit;

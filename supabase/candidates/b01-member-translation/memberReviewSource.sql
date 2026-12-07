-- Inactive B01 candidate. Requires persistence.sql; do not deploy independently.
-- A member-written review on an AI service is not generated AI content.
begin;

create function public.member_translation_ai_service_review(review_id_value uuid)
returns table(id uuid, body text, author_id uuid, service_activity_id uuid, created_at timestamptz,
  parent_actor_id uuid, parent_occurred_at timestamptz, parent_disclosure text)
language plpgsql security definer set search_path = pg_catalog
set statement_timeout = '10s' set lock_timeout = '3s' as $$
declare
  viewer uuid := translation_private.require_member_identity();
  policy translation_private.policy%rowtype;
begin
  select p.* into policy from translation_private.policy p where p.singleton for share;
  if not found or not policy.enabled or not policy.member_processing_approved
    or not policy.language_quality_approved or review_id_value is null then return; end if;
  if not translation_private.member_eligible(viewer) then return; end if;
  perform 1 from translation_private.consents c
    where c.member_id = viewer and c.policy_version = policy.version
      and c.granted and c.revoked_at is null for share;
  if not found then return; end if;

  return query
    select item.id, item.body, item.reviewer_id, item.service_activity_id, item.created_at,
      parent.actor_profile_id, parent.occurred_at, settings.disclosure
    from public.beta_synthetic_service_reviews item
    join public.beta_synthetic_activities parent on parent.id = item.service_activity_id
    join public.beta_synthetic_activity_settings settings on settings.singleton and settings.enabled
    where item.id = review_id_value and item.status = 'approved' and item.deleted_at is null
      and char_length(btrim(item.body)) between 4 and 2000
      and public.is_real_active_profile(item.reviewer_id)
      and public.can_view_public_profile(item.reviewer_id)
      and parent.activity_type = 'service' and parent.parent_activity_id is null
      and public.is_visible_beta_synthetic_activity(parent.id, array['service'])
      and not exists (
        select 1 from public.beta_synthetic_profile_interactions excluded
        where excluded.profile_id = parent.actor_profile_id and excluded.user_id = viewer
          and excluded.interaction_type in ('hide', 'block')
      )
      and not exists (
        select 1 from public.beta_synthetic_activity_interactions hidden
        where hidden.activity_id = parent.id and hidden.user_id = viewer and hidden.interaction_type = 'hide'
      );
end;
$$;

revoke all on function public.member_translation_ai_service_review(uuid) from public, anon, authenticated, service_role;
grant execute on function public.member_translation_ai_service_review(uuid) to authenticated;

commit;

-- C05 local candidate only. Not installed in staging or production.
-- Profile lifecycle events must not run a global media maintenance sweep.
-- The explicit orphan-maintenance function remains unchanged.
create or replace function public.cleanup_profile_media_dependents_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.cleanup_profile_media_dependents(new.user_id);
  return new;
end;
$$;

create or replace function public.cleanup_profile_secondary_dependents_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.cleanup_account_state_for_unavailable_profile(new.user_id);
  perform public.cleanup_public_content_for_unavailable_profile(new.user_id);
  perform public.cleanup_profile_media_dependents(new.user_id);
  perform public.cleanup_privacy_edges_for_unavailable_profile(new.user_id);
  perform public.cleanup_billing_membership_for_unavailable_profile(new.user_id);
  perform public.cleanup_secondary_activity_dependents();
  perform public.cleanup_saved_items_and_moderation_targets();
  perform public.cleanup_orphan_privacy_edges();
  perform public.cleanup_orphan_billing_membership_dependents();
  return new;
end;
$$;

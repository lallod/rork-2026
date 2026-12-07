CREATE OR REPLACE FUNCTION public.cleanup_profile_media_dependents_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform public.cleanup_profile_media_dependents(new.user_id);
  perform public.cleanup_orphan_media_visibility_dependents();
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.cleanup_profile_secondary_dependents_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform public.cleanup_account_state_for_unavailable_profile(new.user_id);
  perform public.cleanup_public_content_for_unavailable_profile(new.user_id);
  perform public.cleanup_profile_media_dependents(new.user_id);
  perform public.cleanup_privacy_edges_for_unavailable_profile(new.user_id);
  perform public.cleanup_billing_membership_for_unavailable_profile(new.user_id);
  perform public.cleanup_secondary_activity_dependents();
  perform public.cleanup_saved_items_and_moderation_targets();
  perform public.cleanup_orphan_media_visibility_dependents();
  perform public.cleanup_orphan_privacy_edges();
  perform public.cleanup_orphan_billing_membership_dependents();
  return new;
end;
$function$;

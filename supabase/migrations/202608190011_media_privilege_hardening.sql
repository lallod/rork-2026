-- Enforce an explicit least-privilege boundary for the profile media pipeline.
-- Supabase may create direct role grants for newly created RPCs, so revoking
-- only from PUBLIC is not sufficient.

-- Authenticated member endpoints.
revoke all on function public.finalize_profile_photo_variant_upload(uuid, integer, boolean, jsonb)
  from public, anon, authenticated, service_role;
revoke all on function public.commit_profile_photo_replacement(text[])
  from public, anon, authenticated, service_role;
revoke all on function public.resolve_profile_photo_media(uuid[], public.media_variant_kind)
  from public, anon, authenticated, service_role;
revoke all on function public.set_my_profile_photo_visibility(public.profile_photo_visibility_mode)
  from public, anon, authenticated, service_role;
revoke all on function public.request_profile_photo_access(uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.respond_profile_photo_access(uuid, boolean)
  from public, anon, authenticated, service_role;
revoke all on function public.revoke_profile_photo_access(uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.media_feature_enabled(text)
  from public, anon, authenticated, service_role;

grant execute on function public.finalize_profile_photo_variant_upload(uuid, integer, boolean, jsonb)
  to authenticated, service_role;
grant execute on function public.commit_profile_photo_replacement(text[])
  to authenticated, service_role;
grant execute on function public.resolve_profile_photo_media(uuid[], public.media_variant_kind)
  to authenticated, service_role;
grant execute on function public.set_my_profile_photo_visibility(public.profile_photo_visibility_mode)
  to authenticated, service_role;
grant execute on function public.request_profile_photo_access(uuid)
  to authenticated, service_role;
grant execute on function public.respond_profile_photo_access(uuid, boolean)
  to authenticated, service_role;
grant execute on function public.revoke_profile_photo_access(uuid)
  to authenticated, service_role;
grant execute on function public.media_feature_enabled(text)
  to authenticated, service_role;

-- Internal helpers and trigger functions are never callable client RPCs.
revoke all on function public.has_active_match_between(uuid, uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.profile_photo_access_level(uuid, uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.guard_feature_flag_release()
  from public, anon, authenticated, service_role;
revoke all on function public.queue_deleted_profile_photo_media()
  from public, anon, authenticated, service_role;
revoke all on function public.guard_media_asset_not_deleting()
  from public, anon, authenticated, service_role;
revoke all on function public.guard_report_media_not_deleting()
  from public, anon, authenticated, service_role;

grant execute on function public.has_active_match_between(uuid, uuid) to service_role;
grant execute on function public.profile_photo_access_level(uuid, uuid) to service_role;
grant execute on function public.guard_feature_flag_release() to service_role;
grant execute on function public.queue_deleted_profile_photo_media() to service_role;
grant execute on function public.guard_media_asset_not_deleting() to service_role;
grant execute on function public.guard_report_media_not_deleting() to service_role;

-- Admin RPCs remain callable by signed-in admins and enforce is_admin()
-- internally. Ordinary signed-in members receive an error.
revoke all on function public.admin_media_pipeline_overview()
  from public, anon, authenticated, service_role;
revoke all on function public.admin_media_cleanup_dry_run(integer)
  from public, anon, authenticated, service_role;
revoke all on function public.admin_capture_media_storage_snapshot()
  from public, anon, authenticated, service_role;
revoke all on function public.admin_media_storage_status()
  from public, anon, authenticated, service_role;
revoke all on function public.admin_media_legacy_migration_status()
  from public, anon, authenticated, service_role;

grant execute on function public.admin_media_pipeline_overview() to authenticated, service_role;
grant execute on function public.admin_media_cleanup_dry_run(integer) to authenticated, service_role;
grant execute on function public.admin_capture_media_storage_snapshot() to authenticated, service_role;
grant execute on function public.admin_media_storage_status() to authenticated, service_role;
grant execute on function public.admin_media_legacy_migration_status() to authenticated, service_role;

-- Destructive or migration-oriented RPCs stay service-role-only.
revoke all on function public.admin_moderate_profile_photo_media(uuid, public.moderation_status, text, uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.media_asset_reference_count(uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.service_claim_media_deletions(integer)
  from public, anon, authenticated, service_role;
revoke all on function public.service_complete_media_deletion(uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.service_fail_media_deletion(uuid, text, timestamptz)
  from public, anon, authenticated, service_role;
revoke all on function public.service_commit_profile_photo_legacy_migration(uuid, text, uuid, jsonb)
  from public, anon, authenticated, service_role;

grant execute on function public.admin_moderate_profile_photo_media(uuid, public.moderation_status, text, uuid)
  to service_role;
grant execute on function public.media_asset_reference_count(uuid) to service_role;
grant execute on function public.service_claim_media_deletions(integer) to service_role;
grant execute on function public.service_complete_media_deletion(uuid) to service_role;
grant execute on function public.service_fail_media_deletion(uuid, text, timestamptz) to service_role;
grant execute on function public.service_commit_profile_photo_legacy_migration(uuid, text, uuid, jsonb)
  to service_role;

-- Clients read only what their RLS policies allow. All writes happen through
-- the validated RPCs above or through service-role moderation/maintenance.
revoke all on table public.media_variants from anon, authenticated;
revoke all on table public.profile_photo_privacy_settings from anon, authenticated;
revoke all on table public.photo_access_requests from anon, authenticated;
revoke all on table public.photo_access_grants from anon, authenticated;
revoke all on table public.media_processing_jobs from anon, authenticated;
revoke all on table public.media_moderation_decisions from anon, authenticated;
revoke all on table public.media_deletion_queue from anon, authenticated;
revoke all on table public.media_storage_snapshots from anon, authenticated;

grant select on table public.media_variants to authenticated;
grant select on table public.profile_photo_privacy_settings to authenticated;
grant select on table public.photo_access_requests to authenticated;
grant select on table public.photo_access_grants to authenticated;
grant select on table public.media_deletion_queue to authenticated;

notify pgrst, 'reload schema';

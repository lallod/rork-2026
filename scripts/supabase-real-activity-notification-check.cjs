const fs = require("node:fs");
const path = require("node:path");

const root = process.cwd();
const migrationsRoot = path.join(root, "supabase", "migrations");
const baseMigrationPath = path.join(migrationsRoot, "202607100001_real_activity_notifications.sql");
const typeMigrationPath = path.join(migrationsRoot, "202607100002_precise_notification_types.sql");
const contactMigrationPath = path.join(migrationsRoot, "202607100003_contact_request_notifications.sql");
const recipientGateMigrationPath = path.join(migrationsRoot, "202607100004_notification_recipient_gate.sql");
const visibilityCleanupMigrationPath = path.join(migrationsRoot, "202607100005_notification_visibility_cleanup.sql");
const relationshipCleanupMigrationPath = path.join(migrationsRoot, "202607100006_profile_relationship_cleanup.sql");
const publicContentCleanupMigrationPath = path.join(migrationsRoot, "202607100007_profile_public_content_cleanup.sql");
const savedItemsModerationCleanupMigrationPath = path.join(migrationsRoot, "202607100008_saved_items_and_moderation_target_cleanup.sql");
const savedItemsReportsGuardMigrationPath = path.join(migrationsRoot, "202607100009_saved_items_and_reports_insert_guards.sql");
const userActivityWriteGuardsMigrationPath = path.join(migrationsRoot, "202607100010_user_activity_write_guards.sql");
const contentWriteGuardsMigrationPath = path.join(migrationsRoot, "202607100011_content_write_guards.sql");
const mediaVisibilityCleanupMigrationPath = path.join(migrationsRoot, "202607100012_media_visibility_cleanup.sql");
const privacyEdgeCleanupMigrationPath = path.join(migrationsRoot, "202607100013_privacy_edge_cleanup_and_guards.sql");
const billingMembershipCleanupMigrationPath = path.join(migrationsRoot, "202607100014_billing_membership_visibility_cleanup.sql");
const secondaryActivityAccountCleanupMigrationPath = path.join(migrationsRoot, "202607100015_secondary_activity_and_account_state_cleanup.sql");
const masterDataReleaseGuardsMigrationPath = path.join(migrationsRoot, "202607100016_master_data_release_guards.sql");
const adminAuditReviewGuardsMigrationPath = path.join(migrationsRoot, "202607100017_admin_audit_and_review_guards.sql");
const reportEvidenceTargetGuardsMigrationPath = path.join(migrationsRoot, "202607100018_report_evidence_and_target_guards.sql");
const appNotificationApiPath = path.join(root, "rork-2026-main", "expo", "lib", "api", "notifications.ts");
const appNotificationTypesPath = path.join(root, "rork-2026-main", "expo", "types", "domain.ts");
const appNotificationScreenPath = path.join(root, "rork-2026-main", "expo", "app", "(tabs)", "notifications", "index.tsx");
const failures = [];

if (!fs.existsSync(baseMigrationPath)) {
  failures.push("Missing real activity notification migration.");
} else {
  const sql = [
    fs.readFileSync(baseMigrationPath, "utf8"),
    fs.existsSync(typeMigrationPath) ? fs.readFileSync(typeMigrationPath, "utf8") : "",
    fs.existsSync(contactMigrationPath) ? fs.readFileSync(contactMigrationPath, "utf8") : "",
    fs.existsSync(recipientGateMigrationPath) ? fs.readFileSync(recipientGateMigrationPath, "utf8") : "",
    fs.existsSync(visibilityCleanupMigrationPath) ? fs.readFileSync(visibilityCleanupMigrationPath, "utf8") : "",
    fs.existsSync(relationshipCleanupMigrationPath) ? fs.readFileSync(relationshipCleanupMigrationPath, "utf8") : "",
    fs.existsSync(publicContentCleanupMigrationPath) ? fs.readFileSync(publicContentCleanupMigrationPath, "utf8") : "",
    fs.existsSync(savedItemsModerationCleanupMigrationPath) ? fs.readFileSync(savedItemsModerationCleanupMigrationPath, "utf8") : "",
    fs.existsSync(savedItemsReportsGuardMigrationPath) ? fs.readFileSync(savedItemsReportsGuardMigrationPath, "utf8") : "",
    fs.existsSync(userActivityWriteGuardsMigrationPath) ? fs.readFileSync(userActivityWriteGuardsMigrationPath, "utf8") : "",
    fs.existsSync(contentWriteGuardsMigrationPath) ? fs.readFileSync(contentWriteGuardsMigrationPath, "utf8") : "",
    fs.existsSync(mediaVisibilityCleanupMigrationPath) ? fs.readFileSync(mediaVisibilityCleanupMigrationPath, "utf8") : "",
    fs.existsSync(privacyEdgeCleanupMigrationPath) ? fs.readFileSync(privacyEdgeCleanupMigrationPath, "utf8") : "",
    fs.existsSync(billingMembershipCleanupMigrationPath) ? fs.readFileSync(billingMembershipCleanupMigrationPath, "utf8") : "",
    fs.existsSync(secondaryActivityAccountCleanupMigrationPath) ? fs.readFileSync(secondaryActivityAccountCleanupMigrationPath, "utf8") : "",
    fs.existsSync(masterDataReleaseGuardsMigrationPath) ? fs.readFileSync(masterDataReleaseGuardsMigrationPath, "utf8") : "",
    fs.existsSync(adminAuditReviewGuardsMigrationPath) ? fs.readFileSync(adminAuditReviewGuardsMigrationPath, "utf8") : "",
    fs.existsSync(reportEvidenceTargetGuardsMigrationPath) ? fs.readFileSync(reportEvidenceTargetGuardsMigrationPath, "utf8") : "",
  ].join("\n");
  const requiredMarkers = [
    "create or replace function public.create_real_activity_notification",
    "create or replace function public.notify_profile_follow",
    "create or replace function public.notify_profile_connection",
    "create or replace function public.notify_post_comment",
    "create or replace function public.notify_post_reaction",
    "create or replace function public.notify_post_comment_reaction",
    "create or replace function public.notify_story_reaction",
    "create or replace function public.notify_message_recipients",
    "create or replace function public.notify_match_users",
    "create or replace function public.notify_question_answer",
    "create or replace function public.notify_event_rsvp",
    "create or replace function public.notify_service_review",
    "create or replace function public.notify_message_request_pending",
    "create or replace function public.notify_message_request_accepted",
    "create or replace function public.notify_service_contact",
    "profile_follows_insert_real_activity_notification",
    "profile_connections_insert_real_activity_notification",
    "post_comments_real_activity_notification",
    "post_reactions_real_activity_notification",
    "post_comment_reactions_real_activity_notification",
    "story_reactions_real_activity_notification",
    "messages_real_activity_notification",
    "matches_insert_real_activity_notification",
    "answers_real_activity_notification",
    "event_rsvps_insert_real_activity_notification",
    "service_reviews_real_activity_notification",
    "message_requests_insert_real_activity_notification",
    "message_requests_accept_real_activity_notification",
    "service_contacts_real_activity_notification",
    "p.status = 'active'",
    "coalesce(p.is_synthetic_user, false) = false",
    "create or replace function public.is_real_active_profile",
    "create or replace function public.cleanup_profile_visibility_dependents",
    "profiles_visibility_dependents_cleanup",
    "posts_notification_dependents_cleanup",
    "questions_notification_dependents_cleanup",
    "events_notification_dependents_cleanup",
    "service_providers_notification_dependents_cleanup",
    "create or replace function public.is_unavailable_relationship_profile",
    "create or replace function public.cleanup_profile_relationship_dependents",
    "profiles_relationship_dependents_cleanup",
    "update public.profile_follows",
    "update public.profile_connections",
    "delete from public.dating_actions",
    "update public.matches",
    "update public.conversations",
    "update public.message_requests",
    "create or replace function public.is_unavailable_public_profile",
    "create or replace function public.cleanup_public_content_for_unavailable_profile",
    "create or replace function public.cleanup_profile_public_content_dependents",
    "profiles_public_content_dependents_cleanup",
    "update public.posts",
    "update public.post_comments",
    "delete from public.post_reactions",
    "update public.stories",
    "update public.questions",
    "update public.answers",
    "update public.events",
    "update public.service_providers",
    "update public.services",
    "update public.service_offerings",
    "update public.service_listings",
    "create or replace function public.is_visible_saved_item",
    "create or replace function public.is_visible_moderation_target",
    "create or replace function public.cleanup_saved_items_and_moderation_targets",
    "profiles_saved_items_moderation_dependents_cleanup",
    "delete from public.saved_items",
    "update public.reports",
    "update public.content_moderation_queue",
    "create or replace function public.guard_saved_item_visible_target",
    "saved_items_visible_target_guard",
    "create or replace function public.guard_pending_report_visible_target",
    "reports_pending_visible_target_guard",
    "create or replace function public.require_real_active_profile",
    "dating_actions_visible_profiles_guard",
    "profile_follows_visible_profiles_guard",
    "profile_connections_visible_profiles_guard",
    "message_requests_visible_profiles_guard",
    "matches_visible_profiles_guard",
    "conversation_members_visible_profile_guard",
    "messages_visible_sender_conversation_guard",
    "post_comments_visible_target_guard",
    "post_reactions_visible_target_guard",
    "post_comment_reactions_visible_target_guard",
    "story_reactions_visible_target_guard",
    "event_rsvps_visible_target_guard",
    "service_contacts_visible_target_guard",
    "service_reviews_visible_target_guard",
    "create or replace function public.is_writable_service_provider",
    "media_assets_visible_owner_guard",
    "profile_photos_visible_owner_guard",
    "profile_verifications_visible_owner_guard",
    "posts_visible_author_guard",
    "post_media_visible_target_guard",
    "stories_visible_author_guard",
    "questions_visible_author_guard",
    "answers_visible_author_question_guard",
    "events_visible_organizer_guard",
    "service_providers_visible_owner_guard",
    "services_visible_provider_guard",
    "service_offerings_visible_provider_guard",
    "service_listings_visible_provider_guard",
    "service_gallery_visible_service_guard",
    "create or replace function public.cleanup_profile_media_dependents",
    "create or replace function public.cleanup_orphan_media_visibility_dependents",
    "profiles_media_dependents_cleanup",
    "update public.profile_photos",
    "update public.profile_verifications",
    "update public.post_media",
    "delete from public.service_gallery",
    "update public.media_assets",
    "create or replace function public.cleanup_privacy_edges_for_unavailable_profile",
    "create or replace function public.cleanup_orphan_privacy_edges",
    "profiles_privacy_edges_cleanup",
    "blocks_visible_profiles_guard",
    "profile_hides_visible_profiles_guard",
    "post_hides_visible_target_guard",
    "update public.blocks",
    "update public.profile_hides",
    "update public.post_hides",
    "create or replace function public.cleanup_billing_membership_for_unavailable_profile",
    "create or replace function public.cleanup_orphan_billing_membership_dependents",
    "profiles_billing_membership_dependents_cleanup",
    "memberships_visible_user_guard",
    "payment_transactions_visible_user_guard",
    "create or replace function public.is_succeeded_payment_for_user",
    "Active service listing requires a succeeded provider-owner payment.",
    "create or replace function public.is_real_available_profile",
    "create or replace function public.cleanup_account_state_for_unavailable_profile",
    "create or replace function public.cleanup_secondary_activity_dependents",
    "profiles_secondary_dependents_cleanup",
    "new.status in ('deleted', 'hidden', 'suspended')",
    "user_settings_available_account_guard",
    "user_locations_available_account_guard",
    "kurdish_culture_info_available_account_guard",
    "dating_preferences_available_account_guard",
    "onboarding_events_available_account_guard",
    "story_views_visible_target_guard",
    "answer_reactions_visible_target_guard",
    "message_read_receipts_visible_target_guard",
    "message_attachments_visible_target_guard",
    "create or replace function public.guard_membership_plan_release",
    "Preview, demo, test, sample, or fake membership plans cannot be active in production.",
    "membership_plans_release_guard",
    "feature_flags_release_guard",
    "profile_options_release_guard",
    "report_categories_release_guard",
    "safety_content_pages_release_guard",
    "app_content_blocks_release_guard",
    "create or replace function public.is_active_admin_profile",
    "create or replace function public.cleanup_orphan_admin_audit_dependents",
    "profiles_admin_audit_dependents_cleanup",
    "admin_sessions_active_admin_guard",
    "admin_actions_active_admin_guard",
    "moderation_status_events_admin_actor_guard",
    "reports_resolution_admin_guard",
    "content_moderation_queue_admin_review_guard",
    "profile_photo_reviews_admin_review_guard",
    "admin_role_permissions_release_guard",
    "create or replace function public.is_valid_report_evidence_media",
    "create or replace function public.cleanup_report_evidence_dependents",
    "Pending report evidence media must belong to the reporter and be available.",
    "'message'",
    "'match'",
  ];

  for (const marker of requiredMarkers) {
    if (!sql.includes(marker)) {
      failures.push(`Real activity notification migration is missing marker: ${marker}`);
    }
  }
}

if (!fs.existsSync(typeMigrationPath)) {
  failures.push("Missing precise notification type migration.");
}

if (!fs.existsSync(contactMigrationPath)) {
  failures.push("Missing contact request notification migration.");
}

if (!fs.existsSync(recipientGateMigrationPath)) {
  failures.push("Missing notification recipient gate migration.");
}

if (!fs.existsSync(visibilityCleanupMigrationPath)) {
  failures.push("Missing notification visibility cleanup migration.");
}

if (!fs.existsSync(relationshipCleanupMigrationPath)) {
  failures.push("Missing profile relationship cleanup migration.");
}

if (!fs.existsSync(publicContentCleanupMigrationPath)) {
  failures.push("Missing profile public content cleanup migration.");
}

if (!fs.existsSync(savedItemsModerationCleanupMigrationPath)) {
  failures.push("Missing saved items and moderation target cleanup migration.");
}

if (!fs.existsSync(savedItemsReportsGuardMigrationPath)) {
  failures.push("Missing saved items and reports insert guard migration.");
}

if (!fs.existsSync(userActivityWriteGuardsMigrationPath)) {
  failures.push("Missing user activity write guards migration.");
}

if (!fs.existsSync(contentWriteGuardsMigrationPath)) {
  failures.push("Missing content write guards migration.");
}

if (!fs.existsSync(mediaVisibilityCleanupMigrationPath)) {
  failures.push("Missing media visibility cleanup migration.");
}

if (!fs.existsSync(privacyEdgeCleanupMigrationPath)) {
  failures.push("Missing privacy edge cleanup migration.");
}

if (!fs.existsSync(billingMembershipCleanupMigrationPath)) {
  failures.push("Missing billing and membership cleanup migration.");
}

if (!fs.existsSync(secondaryActivityAccountCleanupMigrationPath)) {
  failures.push("Missing secondary activity and account state cleanup migration.");
}

if (!fs.existsSync(masterDataReleaseGuardsMigrationPath)) {
  failures.push("Missing master data release guards migration.");
}

if (!fs.existsSync(adminAuditReviewGuardsMigrationPath)) {
  failures.push("Missing admin audit and review guards migration.");
}

if (!fs.existsSync(reportEvidenceTargetGuardsMigrationPath)) {
  failures.push("Missing report evidence and target guards migration.");
}

const appNotificationApi = fs.existsSync(appNotificationApiPath) ? fs.readFileSync(appNotificationApiPath, "utf8") : "";
const appNotificationTypes = fs.existsSync(appNotificationTypesPath) ? fs.readFileSync(appNotificationTypesPath, "utf8") : "";
const appNotificationScreen = fs.existsSync(appNotificationScreenPath) ? fs.readFileSync(appNotificationScreenPath, "utf8") : "";
for (const marker of ["\"message\"", "type === \"message\"", "if (type === \"message\") return \"message\""]) {
  if (!appNotificationApi.includes(marker) && !appNotificationTypes.includes(marker) && !appNotificationScreen.includes(marker)) {
    failures.push(`Frontend notification handling is missing marker: ${marker}`);
  }
}

if (failures.length > 0) {
  console.error("Supabase real activity notification check failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log("Supabase real activity notification check passed.");

const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { spawnSync } = require("node:child_process");
const { loadLocalTargetContext } = require("./lib/load-local-target-context.cjs");

const root = path.resolve(__dirname, "..");
const minute = 60_000;
const stages = [
  { id: "scan_policy_tests", group: "source", command: "node scripts/master-scan-runner-test.cjs", timeout: 2 * minute, risk: "local" },
  { id: "eas_environment_policy_tests", group: "security", command: "pnpm eas:environment-policy-test", timeout: 2 * minute, risk: "local" },
  { id: "route_auth_policy_tests", group: "security", command: "node scripts/app-route-auth-boundary-test.cjs", timeout: 2 * minute, risk: "local" },
  { id: "secrets_policy_tests", group: "security", command: "node scripts/secrets-scan-policy-test.cjs", timeout: 2 * minute, risk: "local" },
  { id: "device_backup_policy", group: "security", command: "node scripts/device-backup-policy-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "ios_event_cover_backup", group: "security", command: "node scripts/ios-event-cover-backup-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "api_auth_storage", group: "security", command: "node scripts/api-auth-storage-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "artifact_secret_policy_tests", group: "security", command: "node scripts/artifact-secret-policy-test.cjs", timeout: 2 * minute, risk: "local" },
  { id: "artifact_secrets", group: "security", command: "node scripts/artifact-secrets-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "edge_inventory_policy_tests", group: "security", command: "node scripts/edge-deployment-inventory-test.cjs", timeout: 2 * minute, risk: "local" },
  { id: "database_read_policy_tests", group: "security", command: "node scripts/database-read-guard-test.cjs", timeout: 2 * minute, risk: "local" },
  { id: "profile_read_policy_tests", group: "security", command: "node scripts/profile-access-read-audit-test.cjs", timeout: 2 * minute, risk: "local" },
  { id: "social_profiles_behavior", group: "security", command: "node scripts/active-app-social-profiles-behavior-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "service_probe_policy_tests", group: "security", command: "node scripts/service-probe-policy-test.cjs", timeout: 2 * minute, risk: "local" },
  { id: "image_parser_exposure", group: "dependencies", command: "node scripts/image-parser-exposure-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "scripts", group: "source", command: "pnpm scripts:check", timeout: 2 * minute, risk: "local" },
  { id: "i18n_coverage", group: "quality", command: "pnpm i18n:check", timeout: 3 * minute, risk: "local" },
  { id: "i18n_formatting", group: "quality", command: "node scripts/i18n-format-data.cjs --check && node scripts/i18n-format-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "language_startup", group: "quality", command: "node scripts/language-startup-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "welcome_mobile_polish", group: "quality", command: "node scripts/welcome-mobile-polish-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "public_document_links", group: "quality", command: "node scripts/public-document-links-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "auth_mobile_presentation", group: "quality", command: "node scripts/auth-mobile-presentation-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "registration_draft_safety", group: "quality", command: "node scripts/registration-draft-safety-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "native_draft_encryption", group: "security", command: "node scripts/draft-encryption-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "message_outbox_encryption", group: "security", command: "node scripts/message-outbox-encryption-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "chat_draft_encryption", group: "security", command: "node scripts/chat-draft-encryption-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "local_message_encryption", group: "security", command: "node scripts/local-message-encryption-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "draft_cover_encryption", group: "security", command: "node scripts/draft-cover-encryption-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "media_recovery_encryption", group: "security", command: "node scripts/media-recovery-encryption-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "media_recovery_scope", group: "security", command: "node scripts/media-recovery-scope-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "story_journal_encryption", group: "security", command: "node scripts/story-journal-encryption-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "verification_attempt_encryption", group: "security", command: "node scripts/verification-attempt-encryption-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "local_profile_encryption", group: "security", command: "node scripts/local-profile-encryption-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "local_profile_commit", group: "security", command: "node scripts/local-profile-commit-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "local_social_encryption", group: "security", command: "node scripts/local-social-encryption-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "local_safety_encryption", group: "security", command: "node scripts/local-safety-encryption-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "local_event_encryption", group: "security", command: "node scripts/local-event-encryption-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "local_feed_encryption", group: "security", command: "node scripts/local-feed-encryption-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "local_question_encryption", group: "security", command: "node scripts/local-question-encryption-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "local_service_membership_encryption", group: "security", command: "node scripts/local-service-membership-encryption-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "notification_read_state", group: "quality", command: "node scripts/notification-read-state-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "local_preferences_encryption", group: "security", command: "node scripts/local-preferences-encryption-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "story_marker_help", group: "quality", command: "node scripts/story-marker-help-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "registration_draft_cleanup", group: "quality", command: "node scripts/registration-draft-cleanup-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "onboarding_draft_safety", group: "quality", command: "node scripts/onboarding-draft-safety-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "onboarding_draft_cleanup", group: "quality", command: "node scripts/onboarding-draft-cleanup-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "onboarding_draft_repair", group: "quality", command: "node scripts/onboarding-draft-repair-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "new_user_content_policy", group: "security", command: "node scripts/new-user-content-audit-test.cjs", timeout: 2 * minute, risk: "local" },
  { id: "discovery_refresh_behavior", group: "quality", command: "node scripts/discovery-refresh-behavior-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "app_data_profile_dependencies", group: "quality", command: "node scripts/app-data-profile-dependencies-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "current_profile_load", group: "quality", command: "node scripts/current-profile-load-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "current_profile_account_read", group: "quality", command: "node scripts/current-profile-account-read-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "repository_hygiene", group: "quality", command: "node scripts/repository-file-audit-test.cjs && node scripts/repository-file-audit.cjs", timeout: 2 * minute, risk: "local" },
  { id: "buttons", group: "source", command: "node scripts/button-integrity-check.cjs --active-app", timeout: 2 * minute, risk: "local" },
  { id: "routes", group: "source", command: "node scripts/route-integrity-check.cjs --active-app", timeout: 2 * minute, risk: "local" },
  { id: "config", group: "source", command: "node scripts/config-integrity-check.cjs --active-app", timeout: 2 * minute, risk: "local" },
  { id: "env", group: "source", command: "node scripts/env-example-integrity-check.cjs --active-app", timeout: 2 * minute, risk: "local" },
  { id: "frontend_env", group: "source", command: "pnpm frontend:production-env-check", timeout: 2 * minute, risk: "local" },
  { id: "live_data_path", group: "source", command: "pnpm frontend:live-data-path-check", timeout: 2 * minute, risk: "local" },
  { id: "supabase_env", group: "source", command: "pnpm supabase:env-check", timeout: 2 * minute, risk: "local" },
  { id: "supabase_architecture", group: "source", command: "pnpm supabase:architecture-check", timeout: 2 * minute, risk: "local" },
  { id: "supabase_live_surface", group: "source", command: "pnpm supabase:live-surface-check", timeout: 2 * minute, risk: "local" },
  { id: "activity_notifications", group: "source", command: "pnpm supabase:activity-notifications-check", timeout: 2 * minute, risk: "local" },
  { id: "secrets", group: "security", command: "node scripts/secrets-integrity-check.cjs --active-app", timeout: 3 * minute, risk: "local" },
  { id: "network", group: "security", command: "node scripts/network-integrity-check.cjs --active-app", timeout: 2 * minute, risk: "local" },
  { id: "runtime", group: "security", command: "node scripts/runtime-integrity-check.cjs --active-app", timeout: 2 * minute, risk: "local" },
  { id: "runtime_policy_tests", group: "security", command: "node scripts/runtime-integrity-policy-test.cjs", timeout: 2 * minute, risk: "local" },
  { id: "settings_account_safety", group: "security", command: "node scripts/remaining-work-audit-probes.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "monitoring", group: "security", command: "pnpm monitoring:check", timeout: 2 * minute, risk: "local" },
  { id: "implementation", group: "source", command: "pnpm implementation:check", timeout: 3 * minute, risk: "local" },
  { id: "synthetic_contract", group: "source", command: "pnpm synthetic:check", timeout: 2 * minute, risk: "local" },
  { id: "synthetic_remote_strict", group: "provider", command: "pnpm synthetic:deploy-check:strict", timeout: 3 * minute, failureStatus: "FINDING", risk: "target-write" },
  { id: "asset_budget", group: "quality", command: "pnpm active-app:asset-budget-check", timeout: 2 * minute, risk: "local" },
  { id: "performance_contract", group: "quality", command: "node scripts/active-app-performance-integrity-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "write_concurrency_contract", group: "quality", command: "node scripts/active-app-write-concurrency-integrity-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "media_contract", group: "quality", command: "node scripts/active-app-media-upload-integrity-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "verification_recovery", group: "security", command: "node scripts/verification-recovery-behavior-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "verification_project_recovery", group: "security", command: "node scripts/verification-project-recovery-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "verification_account_deletion", group: "security", command: "node scripts/verification-account-deletion-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "local_cleanup_status", group: "security", command: "node scripts/local-cleanup-status-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "edit_profile_safety", group: "security", command: "node scripts/edit-profile-safety-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "auth_mutation_safety", group: "security", command: "node scripts/auth-mutation-safety-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "provider_email_locale", group: "quality", command: "node scripts/provider-email-locale-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "provider_email_event", group: "security", command: "node scripts/provider-email-event-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "provider_email_binding", group: "security", command: "node scripts/provider-email-binding-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "provider_email_deduplication", group: "security", command: "node scripts/provider-email-deduplication-check.cjs", timeout: 4 * minute, risk: "local" },
  { id: "creation_draft_safety", group: "quality", command: "node scripts/creation-draft-safety-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "publication_confirmation", group: "quality", command: "node scripts/publication-confirmation-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "publication_account_recovery", group: "quality", command: "node scripts/publication-account-recovery-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "post_publication_recovery", group: "quality", command: "node scripts/post-publication-recovery-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "direct_story_recovery", group: "quality", command: "node scripts/direct-story-recovery-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "story_publication_journal", group: "quality", command: "node scripts/story-publication-journal-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "story_upload_recovery", group: "quality", command: "node scripts/story-upload-recovery-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "composer_image_upload_recovery", group: "quality", command: "node scripts/composer-image-upload-recovery-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "event_service_upload_recovery", group: "quality", command: "node scripts/event-service-upload-recovery-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "report_draft_safety", group: "quality", command: "node scripts/report-draft-safety-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "local_moderation_storage", group: "security", command: "node scripts/local-moderation-storage-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "local_moderation_cleanup", group: "security", command: "node scripts/local-moderation-cleanup-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "report_media_safety", group: "quality", command: "node scripts/report-media-safety-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "support_draft_safety", group: "quality", command: "node scripts/support-draft-safety-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "synthetic_profile_safety", group: "quality", command: "node scripts/synthetic-profile-safety-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "local_preferences_storage", group: "quality", command: "node scripts/local-preferences-storage-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "synthetic_activity_safety", group: "quality", command: "node scripts/synthetic-activity-safety-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "synthetic_comment_safety", group: "quality", command: "node scripts/synthetic-comment-safety-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "synthetic_comment_reads", group: "quality", command: "node scripts/synthetic-comment-read-check.cjs", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "post_comment_reads", group: "quality", command: "node scripts/post-comment-read-check.cjs", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "post_comment_mutations", group: "quality", command: "node scripts/post-comment-mutation-check.cjs", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "post_reaction_safety", group: "quality", command: "node scripts/post-reaction-safety-check.cjs", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "local_story_comment_like_storage", group: "quality", command: "node scripts/local-story-comment-like-storage-check.cjs", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "local_comment_storage", group: "quality", command: "node scripts/local-comment-storage-check.cjs", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "local_saved_storage", group: "quality", command: "node scripts/local-saved-storage-check.cjs", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "local_event_rsvp_storage", group: "quality", command: "node scripts/local-event-rsvp-storage-check.cjs", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "event_rsvp_transport", group: "security", command: "node scripts/event-rsvp-transport-check.cjs", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "own_event_reads", group: "security", command: "node scripts/own-event-reads-check.cjs", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "public_event_reads", group: "security", command: "node scripts/public-event-reads-check.cjs", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "live_event_ui", group: "security", command: "node scripts/live-event-ui-check.cjs", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "event_removal", group: "security", command: "node scripts/event-removal-check.cjs", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
    { id: "local_event_storage", group: "quality", command: "node scripts/local-event-storage-check.cjs", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
    { id: "local_event_visibility", group: "quality", command: "node scripts/local-event-visibility-check.cjs", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
    { id: "local_event_publication", group: "quality", command: "node scripts/local-event-publication-check.cjs", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
    { id: "event_publication_hydration", group: "quality", command: "node scripts/event-publication-hydration-check.cjs", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
    { id: "local_event_recovery", group: "quality", command: "node scripts/local-event-recovery-check.cjs && node scripts/event-submission-restart-check.cjs", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
    { id: "local_event_cover", group: "quality", command: "node scripts/local-event-cover-check.cjs", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
    { id: "native_event_cover", group: "quality", command: "node scripts/native-event-cover-check.cjs", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
    { id: "native_event_cover_cleanup", group: "quality", command: "node scripts/native-event-cover-cleanup-check.cjs", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
    { id: "event_cover_writer_ownership", group: "quality", command: "node scripts/event-cover-writer-ownership-check.cjs", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
    { id: "event_reference_coordination", group: "quality", command: "node scripts/event-reference-coordination-check.cjs", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
    { id: "storage_process_guard", group: "quality", command: "node scripts/storage-process-guard-check.cjs", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
    { id: "event_final_draft_ownership", group: "quality", command: "node scripts/event-final-draft-ownership-check.cjs", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
    { id: "event_durable_cover_ownership", group: "quality", command: "node scripts/event-durable-cover-ownership-check.cjs", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
    { id: "account_deletion_receipt", group: "quality", command: "node scripts/account-deletion-receipt-check.cjs", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
    { id: "local_event_account_deletion", group: "quality", command: "node scripts/local-event-account-deletion-check.cjs", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
    { id: "story_account_deletion", group: "quality", command: "node scripts/story-account-deletion-check.cjs", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "local_post_like_storage", group: "quality", command: "node scripts/local-post-like-storage-check.cjs", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "media_image_safety", group: "security", command: "node scripts/media-image-safety-behavior-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "profile_image_lifecycle", group: "quality", command: "node scripts/profile-image-lifecycle-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "image_render_resources", group: "quality", command: "node scripts/image-render-resources-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "picked_image_ownership", group: "quality", command: "node scripts/picked-image-ownership-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "form_image_ownership", group: "quality", command: "node scripts/form-image-ownership-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "composer_image_ownership", group: "quality", command: "node scripts/composer-image-ownership-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "profile_form_image_ownership", group: "quality", command: "node scripts/profile-form-image-ownership-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "event_service_image_ownership", group: "quality", command: "node scripts/event-service-image-ownership-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "direct_story_image_ownership", group: "quality", command: "node scripts/direct-story-image-ownership-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "chat_image_account", group: "quality", command: "node scripts/chat-image-account-safety-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "chat_voice_text", group: "quality", command: "node scripts/chat-voice-text-safety-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "outbox_recovery", group: "quality", command: "node scripts/message-outbox-recovery-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "local_chat_storage", group: "quality", command: "node scripts/local-chat-storage-safety-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "local_message_project", group: "quality", command: "node scripts/local-message-project-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "local_message_coordination", group: "quality", command: "node scripts/local-message-coordination-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "local_message_request_cleanup", group: "security", command: "node scripts/local-message-request-cleanup-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "local_message_time", group: "quality", command: "node scripts/local-message-time-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "live_message_time", group: "quality", command: "node scripts/live-message-time-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "api_message_reads", group: "security", command: "node scripts/api-message-read-safety-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "api_message_history", group: "security", command: "node scripts/api-message-history-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "api_message_http", group: "security", command: "node scripts/api-message-http-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "api_message_send", group: "security", command: "node scripts/api-message-send-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "social_list_pagination", group: "quality", command: "node scripts/social-list-pagination-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "profile_follow_safety", group: "security", command: "node scripts/profile-follow-safety-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "reduced_motion", group: "quality", command: "node scripts/reduced-motion-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "web_refresh_control", group: "quality", command: "node scripts/web-refresh-control-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "swipe_action_safety", group: "security", command: "node scripts/swipe-action-safety-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "chat_composer_retry", group: "quality", command: "node scripts/chat-composer-retry-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "local_send_restart", group: "quality", command: "node scripts/local-send-restart-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "local_send_draft_recovery", group: "quality", command: "node scripts/local-send-draft-recovery-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "local_send_legacy_recovery", group: "quality", command: "node scripts/local-send-legacy-recovery-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "chat_draft_route_recovery", group: "quality", command: "node scripts/chat-draft-route-recovery-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "chat_draft_repair", group: "quality", command: "node scripts/chat-draft-repair-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "chat_draft_copies", group: "quality", command: "node scripts/chat-draft-copies-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "chat_draft_copy_management", group: "quality", command: "node scripts/chat-draft-copy-management-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "chat_draft_library", group: "quality", command: "node scripts/chat-draft-library-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "chat_draft_data_export", group: "quality", command: "node scripts/chat-draft-data-export-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "chat_draft_copy_disposal", group: "quality", command: "node scripts/chat-draft-copy-disposal-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "message_outbox_project", group: "quality", command: "node scripts/message-outbox-project-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "uncertain_message_review", group: "quality", command: "node scripts/uncertain-message-review-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "message_history_account", group: "quality", command: "node scripts/message-history-account-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "message_read_receipt", group: "quality", command: "node scripts/message-read-receipt-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "message_inbox_account", group: "quality", command: "node scripts/message-inbox-account-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "message_request_action", group: "quality", command: "node scripts/message-request-action-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "message_foreground", group: "quality", command: "node scripts/message-foreground-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "message_send_foreground", group: "quality", command: "node scripts/message-send-foreground-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "story_reply_recovery", group: "quality", command: "node scripts/story-reply-recovery-check.cjs && node scripts/story-report-navigation-check.cjs && node scripts/story-expiry-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "native_media_lifecycle", group: "quality", command: "node scripts/native-media-lifecycle-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "message_send_acknowledgement", group: "quality", command: "node scripts/message-send-acknowledgement-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "local_message_request_storage", group: "quality", command: "node scripts/local-message-request-storage-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "message_list_validation", group: "quality", command: "node scripts/message-list-validation-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "message_history_validation", group: "quality", command: "node scripts/message-history-validation-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "message_pagination", group: "quality", command: "node scripts/message-pagination-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "chat_presentation", group: "quality", command: "node scripts/chat-presentation-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "chat_mobile_polish", group: "quality", command: "node scripts/chat-mobile-polish-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "message_refresh_budget", group: "quality", command: "node scripts/message-refresh-budget-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "synthetic_message_history", group: "quality", command: "node scripts/synthetic-message-history-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "synthetic_message_history_sql", group: "quality", command: "node scripts/synthetic-message-history-sql-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "synthetic_message_send", group: "security", command: "node scripts/synthetic-message-send-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "message_inbox_handoff", group: "quality", command: "node scripts/message-inbox-handoff-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "chat_send_finalization", group: "quality", command: "node scripts/chat-send-finalization-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "chat_outbox_draft_recovery", group: "quality", command: "node scripts/chat-outbox-draft-recovery-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "chat_share_context_recovery", group: "quality", command: "node scripts/chat-share-context-recovery-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "chat_draft_persistence", group: "quality", command: "node scripts/chat-draft-persistence-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "chat_draft_deletion", group: "quality", command: "node scripts/chat-draft-deletion-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "chat_draft_project", group: "quality", command: "node scripts/chat-draft-project-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "message_outbox_deletion", group: "quality", command: "node scripts/message-outbox-deletion-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "auth_session_contract", group: "security", command: "node scripts/active-app-auth-session-integrity-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "account_isolation_behavior", group: "security", command: "node scripts/account-isolation-behavior-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "api_session_races", group: "security", command: "node scripts/client-session-race-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "profile_validation_behavior", group: "quality", command: "node scripts/profile-birthday-behavior-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "final_edge_cases_behavior", group: "quality", command: "node scripts/final-edge-cases-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "preferences_write_safety", group: "security", command: "node scripts/preferences-write-safety-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "discovery_pagination_safety", group: "quality", command: "node scripts/discovery-pagination-safety-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "admin_launch_progress_safety", group: "quality", command: "node scripts/admin-launch-progress-safety-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "admin_plan_status", group: "quality", command: "node scripts/admin-plan-status-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "admin_integration_metadata", group: "quality", command: "node scripts/admin-integration-metadata-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "admin_language_catalog", group: "quality", command: "node scripts/admin-language-catalog-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "admin_language_context_view", group: "quality", command: "node scripts/admin-language-context-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "admin_language_export", group: "quality", command: "node scripts/admin-language-export-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "admin_language_source_reconciliation", group: "quality", command: "node scripts/admin-language-source-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "admin_language_review_rules", group: "quality", command: "node scripts/admin-language-rule-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "admin_language_native_resources", group: "quality", command: "node scripts/admin-language-native-resource-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "admin_language_store_resources", group: "quality", command: "node scripts/admin-language-store-resource-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "admin_language_push_resources", group: "quality", command: "node scripts/admin-language-push-resource-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "admin_language_email_resources", group: "quality", command: "node scripts/admin-language-email-resource-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "admin_language_profile_choices", group: "quality", command: "node scripts/admin-language-profile-choice-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "admin_language_app_content", group: "quality", command: "node scripts/admin-language-app-content-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "app_content_source_actions", group: "quality", command: "node scripts/app-content-source-actions-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "database_text_draft_binding", group: "quality", command: "node scripts/database-text-draft-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "database_source_catalog", group: "quality", command: "node scripts/database-source-catalog-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "admin_database_text_drafts", group: "quality", command: "node scripts/admin-database-text-browser-check.cjs", timeout: 5 * minute, risk: "local" },
  { id: "admin_language_app_content_workbook", group: "quality", command: "node scripts/admin-app-content-workbook-check.cjs", timeout: 5 * minute, risk: "local" },
  { id: "admin_language_app_content_preview", group: "quality", command: "node scripts/admin-app-content-browser-check.cjs", timeout: 5 * minute, risk: "local" },
  { id: "admin_language_profile_choice_workbook", group: "quality", command: "node scripts/admin-profile-choice-workbook-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "admin_language_profile_choice_preview", group: "quality", command: "node scripts/admin-profile-choice-browser-check.cjs", timeout: 5 * minute, risk: "local" },
  { id: "admin_language_review_evidence", group: "quality", command: "node scripts/admin-language-evidence-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "admin_language_saved_workflow", group: "quality", command: "node scripts/admin-language-workflow-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "admin_language_delivery", group: "quality", command: "node scripts/admin-language-delivery-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "language_pack_compatibility", group: "quality", command: "node scripts/language-pack-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "language_pack_startup", group: "quality", command: "node scripts/language-pack-startup-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "language_pack_cache", group: "quality", command: "node scripts/language-pack-cache-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "language_release_candidate", group: "quality", command: "node scripts/language-release-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "language_release_storage", group: "quality", command: "node scripts/language-release-storage-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "language_release_server", group: "quality", command: "node scripts/language-release-server-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "language_release_authority", group: "quality", command: "node scripts/language-authority-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "admin_language_import", group: "quality", command: "node scripts/admin-language-import-check.cjs", timeout: 10 * minute, risk: "local" },
  { id: "admin_language_draft_contract", group: "quality", command: "node scripts/admin-language-draft-contract-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "admin_language_draft_storage", group: "quality", command: "node scripts/admin-language-draft-sql-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "admin_language_draft_gateway", group: "quality", command: "node scripts/admin-language-draft-gateway-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "admin_language_draft_reads", group: "quality", command: "node scripts/admin-language-draft-read-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "admin_language_draft_review", group: "quality", command: "node scripts/admin-language-review-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "admin_language_draft_concurrency_safety", group: "quality", command: "node scripts/admin-language-draft-concurrency-safety-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "admin_language_draft_package_safety", group: "quality", command: "node scripts/admin-language-draft-package-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "admin_language_draft_rehearsal_safety", group: "quality", command: "node scripts/admin-language-draft-rehearsal-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "admin_language_draft_stage_bundle", group: "quality", command: "node scripts/admin-language-draft-stage-bundle-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "admin_language_draft_install_safety", group: "quality", command: "node scripts/admin-language-draft-stage-install-check.cjs", timeout: 3 * minute, risk: "local" },
  { id: "admin_language_draft_edge_preparation", group: "quality", command: "node scripts/admin-language-draft-edge-prepare-check.cjs", timeout: minute, risk: "local" },
  { id: "admin_guard", group: "admin", command: "pnpm admin:guard", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "monitoring_privacy_behavior", group: "security", command: "node scripts/monitoring-privacy-behavior-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "data_export_session_behavior", group: "security", command: "node scripts/data-export-session-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "supabase_auth_storage_behavior", group: "security", command: "node scripts/supabase-auth-storage-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "personal_data_export_cache_behavior", group: "security", command: "node scripts/personal-data-export-cache-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "chat_refresh_behavior", group: "quality", command: "node scripts/active-app-chat-refresh-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "deletion_media_behavior", group: "security", command: "node scripts/account-deletion-media-behavior-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "auth_provider_contract", group: "security", command: "node scripts/active-app-auth-provider-integrity-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "recovery_behavior", group: "security", command: "node scripts/active-app-password-recovery-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "profile_media_behavior", group: "security", command: "node scripts/profile-media-behavior-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "payment_contract", group: "security", command: "node scripts/active-app-payment-integrity-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "push_contract", group: "security", command: "node scripts/active-app-push-delivery-integrity-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "notification_boundary_behavior", group: "security", command: "node scripts/notification-boundary-behavior-check.cjs", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "event_client_behavior", group: "quality", command: "node scripts/community-client-behavior-check.cjs --area=events", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "comment_client_behavior", group: "quality", command: "node scripts/community-client-behavior-check.cjs --area=comments", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "service_client_behavior", group: "quality", command: "node scripts/community-client-behavior-check.cjs --area=services", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "question_client_behavior", group: "security", command: "node scripts/discussion-safety-behavior-check.cjs --area=questions", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "story_client_behavior", group: "quality", command: "node scripts/discussion-safety-behavior-check.cjs --area=stories", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "report_submission_behavior", group: "security", command: "node scripts/discussion-safety-behavior-check.cjs --area=reports", timeout: 2 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "moderation_status_boundary", group: "security", command: "node scripts/moderation-status-boundary-check.cjs", timeout: 2 * minute, risk: "local" },
  { id: "expo_typecheck_lint", group: "build", command: "pnpm rork:check", timeout: 8 * minute, risk: "local" },
  { id: "expo_doctor", group: "build", command: "pnpm rork:doctor", timeout: 8 * minute, risk: "network" },
  { id: "admin_build", group: "build", command: "pnpm web:build", timeout: 12 * minute, risk: "runtime" },
  { id: "admin_doctor", group: "admin", command: "pnpm admin:doctor", timeout: 3 * minute, risk: "runtime" },
  { id: "admin_smoke", group: "admin", command: "pnpm admin:smoke", timeout: 8 * minute, risk: "runtime" },
  { id: "admin_authenticated", group: "admin", command: "node scripts/admin-authenticated-browser-scan.cjs", timeout: 12 * minute, risk: "target-write" },
  { id: "app_route_browser", group: "ui", command: "pnpm rork:web:route-smoke", timeout: 15 * minute, risk: "runtime" },
  { id: "app_interactions", group: "ui", command: "pnpm rork:web:interaction-smoke", timeout: 15 * minute, risk: "runtime" },
  { id: "app_release_browser", group: "ui", command: "pnpm rork:web:release-smoke", timeout: 20 * minute, risk: "runtime" },
  { id: "app_accessibility", group: "accessibility", command: "pnpm accessibility:active-app-scan", timeout: 15 * minute, failureStatus: "FINDING", risk: "runtime" },
  { id: "admin_accessibility", group: "accessibility", command: "node scripts/admin-authenticated-browser-scan.cjs --accessibility", timeout: 15 * minute, failureStatus: "FINDING", risk: "target-write" },
  { id: "active_dependency_audit", group: "dependencies", command: "npm audit --omit=dev", cwd: "rork-2026-main/expo", timeout: 5 * minute, failureStatus: "FINDING", risk: "network" },
  { id: "root_dependency_audit", group: "dependencies", command: "pnpm audit --prod", timeout: 5 * minute, failureStatus: "FINDING", risk: "network" },
  { id: "migration_plan", group: "database", command: "node scripts/supabase-apply-local-migrations.cjs --check", timeout: 3 * minute, failureStatus: "FINDING", risk: "target-read" },
  { id: "database_connect", group: "database", command: "node scripts/supabase-target-connect-check.cjs", timeout: 3 * minute, risk: "target-read" },
  { id: "auth_boundary", group: "database", command: "node scripts/supabase-target-auth-smoke.cjs", timeout: 5 * minute, risk: "target-write" },
  { id: "security_boundary", group: "database", command: "node scripts/supabase-security-boundary-check.cjs", timeout: 5 * minute, risk: "target-read" },
  { id: "admin_role_matrix", group: "database", command: "node scripts/supabase-target-admin-role-matrix.cjs", timeout: 8 * minute, risk: "target-write" },
  { id: "admin_edge", group: "database", command: "node scripts/supabase-target-admin-edge-smoke.cjs", timeout: 8 * minute, risk: "target-write" },
  { id: "deletion_queue", group: "database", command: "node scripts/supabase-account-deletion-queue-smoke.cjs", timeout: 8 * minute, risk: "target-write" },
  { id: "backup_restore_drill", group: "database", command: "node scripts/supabase-target-backup-restore-drill.cjs", timeout: 10 * minute, risk: "target-write" },
  { id: "production_data", group: "database", command: "node scripts/supabase-production-data-readiness-check.cjs", timeout: 8 * minute, failureStatus: "FINDING", risk: "target-read" },
  { id: "database_master_read", group: "database", command: "node scripts/supabase-target-read-query.cjs --file scripts/sql/master-production-read-scan.sql", timeout: 5 * minute, risk: "target-read" },
  { id: "profile_access_read", group: "database", command: "node scripts/profile-access-read-audit.cjs", timeout: 5 * minute, risk: "target-read" },
  { id: "new_user_content", group: "database", command: "node scripts/supabase-new-user-content-surface-check.cjs", timeout: 5 * minute, failureStatus: "FINDING", risk: "target-read" },
  { id: "media_access_inventory", group: "database", command: "node scripts/supabase-target-read-query.cjs --file scripts/sql/media-access-read-inventory.sql", timeout: 5 * minute, risk: "target-read" },
  { id: "notification_inventory", group: "database", command: "node scripts/supabase-target-read-query.cjs --file scripts/sql/notification-read-inventory.sql", timeout: 5 * minute, risk: "target-read" },
  { id: "community_inventory", group: "database", command: "node scripts/supabase-target-read-query.cjs --file scripts/sql/community-read-inventory.sql", timeout: 5 * minute, risk: "target-read" },
  { id: "discussion_safety_inventory", group: "database", command: "node scripts/supabase-target-read-query.cjs --file scripts/sql/discussion-safety-read-inventory.sql", timeout: 5 * minute, risk: "target-read" },
  { id: "database_performance", group: "database", command: "node scripts/supabase-target-read-query.cjs --file scripts/sql/performance-read-scan.sql", timeout: 5 * minute, risk: "target-read" },
  { id: "service_restriction", group: "provider", command: "pnpm supabase:service-restriction-check", timeout: 5 * minute, failureStatus: "BLOCKED", risk: "target-read" },
  { id: "edge_deployment", group: "provider", command: "pnpm supabase:edge-deployment-scan", timeout: 8 * minute, failureStatus: "FINDING", risk: "target-read" },
  { id: "eas_environment", group: "provider", command: "pnpm eas:production-environment-scan", timeout: 8 * minute, failureStatus: "FINDING", risk: "target-read" },
  { id: "native_readiness", group: "release", command: "pnpm native:readiness-check", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "native_assets", group: "release", command: "pnpm native:assets-check", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "store_readiness", group: "release", command: "pnpm store:release-check", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "housekeeping", group: "release", command: "pnpm release:housekeeping-check", timeout: 3 * minute, failureStatus: "FINDING", risk: "local" },
  { id: "live_two_user_lifecycle", group: "live-write", command: "node scripts/supabase-target-full-lifecycle-smoke.cjs --apply --confirm-cleanup", timeout: 20 * minute, risk: "target-write" },
];

function parseOptions(args) {
  const options = { includeLiveWrites: false, listOnly: false, onlyIds: null, resumePath: null, confirmTarget: null };
  const seen = new Set();
  for (const arg of args) {
    if (arg === "--") continue;
    const name = arg.split("=")[0];
    if (seen.has(name)) throw new Error(`Duplicate argument: ${name}`);
    seen.add(name);
    if (arg === "--include-live-writes") options.includeLiveWrites = true;
    else if (arg === "--list") options.listOnly = true;
    else if (arg.startsWith("--only=")) {
      const ids = arg.slice(7).split(",").map((value) => value.trim());
      if (ids.some((id) => !id) || new Set(ids).size !== ids.length) throw new Error("--only requires a non-empty list of unique stage IDs.");
      options.onlyIds = ids;
    } else if (arg.startsWith("--resume=") && arg.slice(9)) options.resumePath = arg.slice(9);
    else if (arg.startsWith("--confirm-target=") && /^[a-z0-9]{20}$/u.test(arg.slice(17))) options.confirmTarget = arg.slice(17);
    else throw new Error(`Unknown or invalid argument: ${name}`);
  }
  return options;
}

function selectStages(options, targetRef, previousReport) {
  const validRisks = new Set(["local", "runtime", "network", "target-read", "target-write"]);
  for (const stage of stages) {
    if (!validRisks.has(stage.risk)) throw new Error(`Stage ${stage.id} has no valid risk classification.`);
  }
  let ids = options.onlyIds;
  if (!ids && previousReport) {
    ids = previousReport.selectedStageIds || previousReport.results?.map((result) => result.id);
    if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length) throw new Error("Resume report has no valid stage selection.");
  }
  if (options.includeLiveWrites && !ids) throw new Error("Live writes require an explicit --only selection or a valid resume report.");
  if (ids) {
    const unknown = ids.filter((id) => !stages.some((stage) => stage.id === id));
    if (unknown.length) throw new Error(`Unknown stage IDs: ${unknown.join(", ")}`);
  }
  const selected = stages.filter((stage) => ids ? ids.includes(stage.id) : stage.risk === "local");
  if (!selected.length) throw new Error("No stages selected.");
  const targetStages = selected.filter((stage) => stage.risk.startsWith("target-"));
  if (targetStages.length && (!/^[a-z0-9]{20}$/u.test(targetRef || "") || options.confirmTarget !== targetRef)) {
    throw new Error("Target checks require --confirm-target=<configured-project-ref> matching SUPABASE_TARGET_PROJECT_REF.");
  }
  const writers = selected.filter((stage) => stage.risk === "target-write");
  if (writers.length && !options.includeLiveWrites) {
    throw new Error(`Explicit write approval required (--include-live-writes): ${writers.map((stage) => stage.id).join(", ")}`);
  }
  if (previousReport?.targetRef && targetStages.length && previousReport.targetRef !== targetRef) {
    throw new Error("Resume target differs from the original report. Start a new scan for a different target.");
  }
  return selected;
}

function reportPassed(report) {
  return report.completed === true
    && report.selectedStageIds.length > 0
    && new Set(report.selectedStageIds).size === report.selectedStageIds.length
    && report.results.length === report.selectedStageIds.length
    && report.selectedStageIds.every((id) => report.results.filter((result) => result.id === id && result.status === "PASS").length === 1);
}

function redactOutput(output) {
  return output
    .replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/gu, "[redacted-private-key]")
    .replace(/\bBearer\s+[^\s"']+/giu, "Bearer [redacted]")
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/gu, "[redacted-jwt]")
    .replace(/\b(?:postgres|postgresql):\/\/[^\s"']+/giu, "[redacted-database-url]")
    .replace(/\b(?:sk|pk)_(?:live|test)_[A-Za-z0-9]+\b/gu, "[redacted-provider-key]")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/giu, "[redacted-email]");
}

function runStage(stage, env, execute = spawnSync) {
  const childEnv = { ...env };
  // Never pass an inherited confirmation to a stage that was not approved to write.
  delete childEnv.SUPABASE_TARGET_CONFIRM;
  if (stage.risk === "target-write") childEnv.SUPABASE_TARGET_CONFIRM = env.SUPABASE_TARGET_PROJECT_REF;
  const startedAt = Date.now();
  const result = execute(env.ComSpec || "cmd.exe", ["/d", "/s", "/c", stage.command], {
    cwd: path.resolve(root, stage.cwd || "."), env: childEnv, encoding: "utf8", timeout: stage.timeout,
    maxBuffer: 50 * 1024 * 1024, windowsHide: true,
  });
  const output = redactOutput(`${result.stdout || ""}${result.stderr || ""}${result.error ? `\n${result.error.message}` : ""}`);
  const timedOut = result.error?.code === "ETIMEDOUT";
  return {
    id: stage.id, group: stage.group, risk: stage.risk, command: stage.command,
    status: timedOut ? "TIMEOUT"
      : result.error || result.signal ? "ERROR"
        : result.status === 0 ? "PASS"
          : result.status === 1 ? stage.failureStatus || "ERROR" : "ERROR",
    exitCode: result.status, signal: result.signal, durationMs: Date.now() - startedAt,
    logFile: `${stage.id}.log`, excerpt: output.trim().slice(-6000), output,
  };
}

function writeReport(report, reportDir) {
  const counts = report.results.reduce((acc, result) => {
    acc[result.status] = (acc[result.status] || 0) + 1;
    return acc;
  }, {});
  report.counts = counts;
  fs.writeFileSync(path.join(reportDir, "results.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
  const lines = [
    "# KurdLove non-stop master scan",
    "",
    ...(report.testSimulation ? ["TEST SIMULATION: mocked commands only. Not application or release evidence.", ""] : []),
    `Started: ${report.startedAt}`,
    `Completed: ${report.completed ? report.completedAt : "in progress"}`,
    `Scope: ${report.scope}; selected ${report.selectedStageIds.length}, not run ${report.notRun.length}`,
    "Passing this selected scan is not a full launch approval.",
    ...(report.resumedFrom ? [`Rerun from: ${report.resumedFrom}. Previous passes were not reused.`] : []),
    "",
    "| Stage | Group | Status | Seconds | Log |",
    "| --- | --- | --- | ---: | --- |",
    ...report.results.map((result) => `| ${result.id} | ${result.group} | ${result.status} | ${(result.durationMs / 1000).toFixed(1)} | ${result.logFile} |`),
    "",
    "## Non-passing stages",
    "",
    ...report.results
      .filter((result) => result.status !== "PASS")
      .flatMap((result) => [`### ${result.id}: ${result.status}`, "", "```text", result.excerpt || "No output", "```", ""]),
    "## Not run", "",
    ...report.notRun.map((stage) => `- ${stage.id} (${stage.risk}): outside the selected scope`),
  ];
  fs.writeFileSync(path.join(reportDir, "summary.md"), `${lines.join("\n")}\n`, "utf8");
}

function main(args = process.argv.slice(2), execute = spawnSync) {
  const options = parseOptions(args);
  if (options.listOnly) {
    for (const stage of stages) console.log(`${stage.id}\t${stage.group}\t${stage.risk}\t${stage.risk === "local" ? "default" : "explicit-selection"}\t${stage.command}`);
    return 0;
  }
  loadLocalTargetContext({ root, allowedKeys: ["SUPABASE_TARGET_PROJECT_REF", "SUPABASE_TARGET_DB_HOST"] });
  const previous = options.resumePath ? JSON.parse(fs.readFileSync(path.resolve(root, options.resumePath), "utf8")) : null;
  const selected = selectStages(options, process.env.SUPABASE_TARGET_PROJECT_REF, previous);
  const runId = `${new Date().toISOString().replace(/[:.]/gu, "-")}-${randomUUID().slice(0, 8)}`;
  const testSimulation = execute !== spawnSync;
  const reportDir = path.join(root, "tmp", testSimulation ? "master-scan-unit-tests" : "master-scan", runId);
  const report = {
    version: 2, testSimulation, startedAt: new Date().toISOString(), root,
    scope: options.onlyIds || previous ? "explicit-selection" : "local-default",
    targetRef: selected.some((stage) => stage.risk.startsWith("target-")) ? process.env.SUPABASE_TARGET_PROJECT_REF : null,
    includeLiveWrites: options.includeLiveWrites, resumedFrom: options.resumePath || null,
    selectedStageIds: selected.map((stage) => stage.id),
    notRun: stages.filter((stage) => !selected.includes(stage)).map(({ id, risk }) => ({ id, risk })),
    completed: false, results: [],
  };
  fs.mkdirSync(reportDir, { recursive: true });
  writeReport(report, reportDir);
  for (const stage of selected) {
    console.log(`[start] ${stage.id} (${stage.risk})`);
    const { output, ...result } = runStage(stage, process.env, execute);
    fs.writeFileSync(path.join(reportDir, result.logFile), output, "utf8");
    report.results.push(result);
    writeReport(report, reportDir);
    console.log(`[${result.status.toLowerCase()}] ${stage.id} (${(result.durationMs / 1000).toFixed(1)}s)`);
  }
  report.completed = true;
  report.completedAt = new Date().toISOString();
  writeReport(report, reportDir);
  const ok = reportPassed(report);
  console.log(JSON.stringify({ ok, scope: report.scope, counts: report.counts, notRun: report.notRun.length,
    results: path.relative(root, path.join(reportDir, "results.json")), summary: path.relative(root, path.join(reportDir, "summary.md")) }));
  return ok ? 0 : 1;
}

module.exports = { stages, parseOptions, selectStages, reportPassed, redactOutput, runStage, main };
if (require.main === module) {
  try { process.exitCode = main(); }
  catch (error) { console.error(`Master scan stopped: ${redactOutput(error.message)}`); process.exitCode = 1; }
}

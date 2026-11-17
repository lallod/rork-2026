const path = require("node:path");
const { Entry } = require("@napi-rs/keyring");
const { Client } = require("pg");
const { loadLocalTargetContext } = require("./lib/load-local-target-context.cjs");

const root = path.resolve(__dirname, "..");
loadLocalTargetContext({
  root,
  allowedKeys: ["SUPABASE_TARGET_PROJECT_REF", "SUPABASE_TARGET_DB_HOST"],
});

const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
const host = process.env.SUPABASE_TARGET_DB_HOST;
if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) throw new Error("Invalid target project ref");
if (!host || !host.endsWith(".pooler.supabase.com")) throw new Error("Invalid target database host");

const allowedAuthenticatedWriters = new Set([
  "accept_beta_invite(invite_code text)",
  "accept_current_legal_policies(accepted_policy_versions jsonb, acceptance_locale text, acceptance_source text, client_platform text, client_app_version text)",
  "admin_update_release_settings(payload jsonb)",
  "admin_update_release_provider_settings(payload jsonb)",
  "admin_assign_profile_role(target_user_id uuid, next_role user_role, change_reason text)",
  "admin_capture_media_storage_snapshot()",
  "admin_enroll_real_beta_tester(target_user_id uuid, assignment_code text, paired_with_label text)",
  "admin_record_beta_test_session(target_invite_id uuid, session_status text, device_label text, build_label text, evidence_note text)",
  "admin_set_beta_synthetic_pool(enabled_value boolean, max_profiles_value integer)",
  "admin_set_beta_synthetic_activity(enabled_value boolean, max_items_per_surface_value integer)",
  "admin_set_beta_synthetic_batch_status(batch_key_value text, status_value text)",
  "assign_synthetic_photo_pool(photos_per_profile integer, clear_existing boolean)",
  "commit_profile_photo_replacement(storage_paths_value text[])",
  "create_beta_synthetic_post_comment(post_activity_id_value uuid, body_value text)",
  "create_beta_synthetic_question_answer(question_activity_id_value uuid, body_value text)",
  "create_beta_synthetic_service_contact(service_activity_id_value uuid, service_name_value text, message_value text)",
  "create_dating_conversation(target_user_id uuid)",
  "create_match_from_dating_action(target_user_id uuid, requester_user_id uuid)",
  "disable_push_device(push_token text, push_installation_id text)",
  "delete_beta_synthetic_post_comment(post_activity_id_value uuid, comment_id_value uuid)",
  "delete_beta_synthetic_question_answer(question_activity_id_value uuid, answer_id_value uuid)",
  "delete_beta_synthetic_service_review(service_activity_id_value uuid, review_id_value uuid)",
  "export_my_data()",
  "finalize_profile_photo_variant_upload(upload_id_value uuid, sort_order_value integer, is_primary_value boolean, variants_value jsonb)",
  "queue_unlinked_report_media_for_deletion(target_media_asset_ids uuid[])",
  "register_push_device(push_token text, push_platform text, push_installation_id text, push_device_name text, push_app_version text, push_project_id text, push_permission_status text)",
  "request_profile_photo_access(owner_user_id uuid)",
  "respond_profile_photo_access(request_id_value uuid, approve boolean)",
  "revoke_profile_photo_access(viewer_user_id uuid)",
  "send_beta_synthetic_profile_message(profile_id_value uuid, body_value text, message_type_value text, media_asset_id_value uuid, media_uri_value text, source_activity_id_value uuid, shared_entity_type_value text, shared_entity_id_value uuid, shared_entity_title_value text, shared_entity_image_value text, shared_entity_meta_value text, client_message_id_value uuid)",
  "send_beta_synthetic_profile_message_v2(profile_id_value uuid, body_value text, message_type_value text, media_asset_id_value uuid, media_uri_value text, source_activity_id_value uuid, shared_entity_type_value text, shared_entity_id_value uuid, shared_entity_title_value text, shared_entity_image_value text, shared_entity_meta_value text, client_message_id_value uuid)",
  "send_message_idempotent(target_user_id uuid, message_client_id uuid, message_body text, message_kind_value text, message_media_asset_id uuid, message_media_uri text, shared_entity_type_value text, shared_entity_id_value uuid, shared_entity_title_value text, shared_entity_image_value text, shared_entity_meta_value jsonb, attachment_storage_path text, attachment_media_url text, attachment_media_type text)",
  "set_beta_synthetic_activity_interaction(activity_id_value uuid, interaction_type_value text, enabled_value boolean, reaction_value text)",
  "set_beta_synthetic_post_comment_reaction(post_activity_id_value uuid, comment_id_value uuid, liked_value boolean)",
  "set_beta_synthetic_profile_interaction(profile_id_value uuid, interaction_type_value text, enabled_value boolean)",
  "set_my_profile_photo_visibility(visibility_mode_value profile_photo_visibility_mode)",
  "sync_synthetic_profile_photos_from_pool()",
  "submit_service_review(target_service_id uuid, review_body text, review_rating integer)",
  "unmatch_dating_pair(target_user_id uuid, requester_user_id uuid)",
  "upsert_beta_synthetic_service_review(service_activity_id_value uuid, body_value text, rating_value integer)",
]);

async function main() {
  const password = new Entry("kurdlove-supabase", projectRef).getPassword();
  if (!password) throw new Error("Supabase database credential was not found");
  const client = new Client({
    host,
    port: 5432,
    user: `postgres.${projectRef}`,
    password,
    database: "postgres",
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 20_000,
  });

  await client.connect();
  try {
    const result = await client.query(`
      select
        p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as signature,
        has_function_privilege('anon', p.oid, 'execute') as anon_can_execute,
        has_function_privilege('authenticated', p.oid, 'execute') as authenticated_can_execute,
        p.prosrc ~* '\\m(insert|update|delete|merge|truncate)\\M' as contains_write_statement
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.prosecdef
      order by signature
    `);
    const anonWriters = result.rows.filter((row) => row.anon_can_execute && row.contains_write_statement);
    const authenticatedWriters = result.rows
      .filter((row) => row.authenticated_can_execute && row.contains_write_statement)
      .map((row) => row.signature);
    const unexpectedAuthenticatedWriters = authenticatedWriters.filter(
      (signature) => !allowedAuthenticatedWriters.has(signature),
    );
    const missingAuthenticatedWriters = [...allowedAuthenticatedWriters].filter(
      (signature) => !authenticatedWriters.includes(signature),
    );
    const notificationFunction = result.rows.find((row) => row.signature.startsWith("create_real_activity_notification("));

    const exposedTriggerFunctions = await client.query(`
      select
        p.oid::regprocedure::text as signature,
        has_function_privilege('anon', p.oid, 'execute') as anon_can_execute,
        has_function_privilege('authenticated', p.oid, 'execute') as authenticated_can_execute
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.prorettype = 'trigger'::regtype
        and not exists (
          select 1
          from pg_depend d
          join pg_extension e on e.oid = d.refobjid
          where d.classid = 'pg_proc'::regclass
            and d.objid = p.oid
            and d.deptype = 'e'
        )
        and (
          has_function_privilege('anon', p.oid, 'execute')
          or has_function_privilege('authenticated', p.oid, 'execute')
        )
      order by signature
    `);

    const mutableSearchPathFunctions = await client.query(`
      select p.oid::regprocedure::text as signature
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname in (
          'touch_updated_at',
          'prevent_preview_paid_activation',
          'prevent_unpaid_service_listing_activation',
          'text_has_preview_marker',
          'normalize_beta_invite_code'
        )
        and not exists (
          select 1
          from unnest(coalesce(p.proconfig, '{}'::text[])) as config(value)
          where config.value like 'search_path=%'
        )
      order by signature
    `);

    const failures = [];
    if (anonWriters.length) failures.push(`${anonWriters.length} anonymous writer functions remain executable`);
    if (unexpectedAuthenticatedWriters.length) failures.push(`Unexpected authenticated writers: ${unexpectedAuthenticatedWriters.join(", ")}`);
    if (missingAuthenticatedWriters.length) failures.push(`Expected authenticated writers missing: ${missingAuthenticatedWriters.join(", ")}`);
    if (!notificationFunction || notificationFunction.anon_can_execute || notificationFunction.authenticated_can_execute) {
      failures.push("create_real_activity_notification is not service-role-only");
    }
    if (exposedTriggerFunctions.rowCount) {
      failures.push(
        `Project trigger functions remain client-executable: ${exposedTriggerFunctions.rows
          .map((row) => row.signature)
          .join(", ")}`,
      );
    }
    if (mutableSearchPathFunctions.rowCount) {
      failures.push(
        `Expected fixed search paths are missing: ${mutableSearchPathFunctions.rows
          .map((row) => row.signature)
          .join(", ")}`,
      );
    }

    console.log(JSON.stringify({
      ok: failures.length === 0,
      projectRef,
      securityDefinerCount: result.rowCount,
      anonymousWriterCount: anonWriters.length,
      anonymousWriters: anonWriters.map((row) => row.signature),
      authenticatedWriterCount: authenticatedWriters.length,
      authenticatedWriters,
      exposedProjectTriggerFunctionCount: exposedTriggerFunctions.rowCount,
      exposedProjectTriggerFunctions: exposedTriggerFunctions.rows,
      mutableSearchPathFunctionCount: mutableSearchPathFunctions.rowCount,
      mutableSearchPathFunctions: mutableSearchPathFunctions.rows.map((row) => row.signature),
      failures,
    }));
    if (failures.length) process.exitCode = 1;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});

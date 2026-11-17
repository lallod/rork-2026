import { jsonResponse, optionsResponse } from "../_shared/cors.ts";
import { createServiceClient, requireActiveAdmin } from "../_shared/supabase.ts";

type JsonObject = Record<string, unknown>;

const syntheticCreationDisabledMessage =
  "Synthetic user creation/import is disabled in production. Use real users and real onboarding data only.";

function objectValue(value: unknown): JsonObject {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : {};
}

function stringValue(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

async function requireSuperAdmin(request: Request) {
  const auth = await requireActiveAdmin(request, {
    superAdminOnly: true,
    forbiddenMessage: "Only active real super admins can hide synthetic batches.",
  });
  if (auth.error) return { error: jsonResponse({ message: auth.error.message }, { status: auth.error.status }) };
  return { user: auth.user, supabase: auth.supabase };
}

async function hideBatch(supabase: ReturnType<typeof createServiceClient>, adminId: string, body: JsonObject) {
  const batchId = stringValue(body.batch_id ?? body.batchId);
  if (!batchId) return jsonResponse({ message: "batch_id is required." }, { status: 400 });

  const now = new Date().toISOString();
  const { data: rows, error } = await supabase
    .from("profiles")
    .update({ status: "hidden", profile_visibility: "none", updated_at: now })
    .eq("is_synthetic_user", true)
    .eq("synthetic_batch_id", batchId)
    .is("deleted_at", null)
    .select("user_id");

  if (error) return jsonResponse({ message: error.message }, { status: 400 });

  const hiddenUserIds = (rows ?? [])
    .map((row) => stringValue(row.user_id))
    .filter(Boolean);

  if (hiddenUserIds.length > 0) {
    const { error: settingsError } = await supabase
      .from("user_settings")
      .update({
        profile_visibility: "none",
        show_online_status: false,
        show_read_receipts: false,
        message_permission: "nobody",
        updated_at: now,
      })
      .in("user_id", hiddenUserIds);

    if (settingsError) return jsonResponse({ message: settingsError.message }, { status: 400 });
  }

  await supabase.from("synthetic_user_batches").update({
    status: "hidden",
    hidden_at: now,
    updated_at: now,
  }).eq("id", batchId);

  await supabase.from("admin_actions").insert({
    admin_id: adminId,
    action: "admin_hide_synthetic_batch",
    target_type: "synthetic_user_batch",
    target_id: batchId,
    metadata: { hidden_count: rows?.length ?? 0 },
  });

  return jsonResponse({ data: { batch_id: batchId, hidden_count: rows?.length ?? 0 } });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return optionsResponse();
  if (request.method !== "POST") return jsonResponse({ message: "Method not allowed" }, { status: 405 });

  const auth = await requireSuperAdmin(request);
  if ("error" in auth) return auth.error;

  const body = objectValue(await request.json().catch(() => ({})));
  const mode = stringValue(body.mode || "dry_run");

  if (mode === "hide_batch") return hideBatch(auth.supabase, auth.user.id, body);

  return jsonResponse({ message: syntheticCreationDisabledMessage }, { status: 410 });
});

import { jsonResponse, optionsResponse } from "../_shared/cors.ts";
import { requireActiveAdmin } from "../_shared/supabase.ts";

const allowedProfileStatuses = new Set(["incomplete", "active", "hidden", "suspended", "deleted"]);

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return optionsResponse();
  if (request.method !== "POST") return jsonResponse({ message: "Method not allowed" }, { status: 405 });

  const auth = await requireActiveAdmin(request);
  if (auth.error) return jsonResponse({ message: auth.error.message }, { status: auth.error.status });
  const { user, supabase } = auth;

  const body = await request.json().catch(() => ({}));
  const { userId, status } = body;
  if (!userId || !status) return jsonResponse({ message: "Missing userId or status" }, { status: 400 });
  if (typeof status !== "string" || !allowedProfileStatuses.has(status)) {
    return jsonResponse({ message: "Unsupported profile status" }, { status: 400 });
  }

  const { data: existingProfile, error: existingProfileError } = await supabase
    .from("profiles")
    .select("status,deleted_at,is_synthetic_user")
    .eq("user_id", userId)
    .maybeSingle();
  if (existingProfileError) return jsonResponse({ message: existingProfileError.message }, { status: 400 });
  if (!existingProfile) return jsonResponse({ message: "Profile not found" }, { status: 404 });
  if (status === "active" && existingProfile.is_synthetic_user === true) {
    return jsonResponse({ message: "Synthetic profiles cannot be activated through production user status updates." }, { status: 400 });
  }
  const isRestoringDeletedProfile = Boolean(existingProfile.deleted_at || existingProfile.status === "deleted") && status === "active";
  if ((existingProfile.deleted_at || existingProfile.status === "deleted") && status !== "active" && status !== "deleted") {
    return jsonResponse({ message: "Deleted profiles can only be restored by setting status to active." }, { status: 400 });
  }

  const updatePayload: Record<string, unknown> = {
    status,
    ...(status === "deleted" ? { deleted_at: new Date().toISOString() } : {}),
    ...(isRestoringDeletedProfile ? { deleted_at: null } : {}),
  };

  const { error } = await supabase.from("profiles").update(updatePayload).eq("user_id", userId);
  if (error) return jsonResponse({ message: error.message }, { status: 400 });

  await supabase.from("admin_actions").insert({
    admin_id: user.id,
    action: "admin_update_user_status",
    target_type: "profile",
    target_id: userId,
    metadata: { status, soft_delete: status === "deleted", restored: isRestoringDeletedProfile },
  });

  return jsonResponse({ data: { updated: true } });
});

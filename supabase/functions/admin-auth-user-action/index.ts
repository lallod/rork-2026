import { jsonResponse, optionsResponse } from "../_shared/cors.ts";
import { requireActiveAdmin } from "../_shared/supabase.ts";

const supportedActions = new Set(["send_password_reset"]);

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return optionsResponse();
  if (request.method !== "POST") return jsonResponse({ message: "Method not allowed" }, { status: 405 });

  const auth = await requireActiveAdmin(request);
  if (auth.error) return jsonResponse({ message: auth.error.message }, { status: auth.error.status });
  const { user, supabase } = auth;

  const body = await request.json().catch(() => ({}));
  const action = typeof body.action === "string" ? body.action : "";
  const userId = typeof body.userId === "string" ? body.userId : "";

  if (!supportedActions.has(action)) {
    return jsonResponse({ message: "Unsupported auth admin action" }, { status: 400 });
  }

  if (action === "send_password_reset") {
    if (!userId) return jsonResponse({ message: "Missing userId" }, { status: 400 });

    const { data: targetProfile, error: profileError } = await supabase
      .from("profiles")
      .select("user_id,email,status,deleted_at,is_synthetic_user")
      .eq("user_id", userId)
      .maybeSingle();

    if (profileError) return jsonResponse({ message: profileError.message }, { status: 400 });
    if (!targetProfile) return jsonResponse({ message: "Target user not found" }, { status: 404 });

    const email = String(targetProfile.email ?? "").trim().toLowerCase();
    if (!email) return jsonResponse({ message: "Target user has no email address" }, { status: 400 });
    if (targetProfile.deleted_at || targetProfile.status !== "active" || targetProfile.is_synthetic_user === true) {
      return jsonResponse({ message: "Password reset emails can only be sent to active real users." }, { status: 400 });
    }

    const redirectTo = Deno.env.get("ADMIN_PASSWORD_RESET_REDIRECT_TO") || undefined;
    const { error } = await supabase.auth.resetPasswordForEmail(email, redirectTo ? { redirectTo } : undefined);
    if (error) return jsonResponse({ message: error.message }, { status: 400 });

    await supabase.from("admin_actions").insert({
      admin_id: user.id,
      action: "admin_send_password_reset",
      target_type: "profile",
      target_id: userId || null,
      metadata: { email },
    });

    return jsonResponse({ data: { sent: true, email } });
  }

  return jsonResponse({ message: "Unsupported auth admin action" }, { status: 400 });
});

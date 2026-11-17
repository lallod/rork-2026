import { jsonResponse, optionsResponse } from "../_shared/cors.ts";
import { createServiceClient, getUserFromRequest } from "../_shared/supabase.ts";

function getBearerToken(request: Request) {
  const authHeader = request.headers.get("Authorization") ?? "";
  return authHeader.replace(/^Bearer\s+/i, "");
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return optionsResponse();
  if (request.method !== "POST") return jsonResponse({ message: "Method not allowed" }, { status: 405 });

  const authToken = getBearerToken(request);
  const user = await getUserFromRequest(request);
  if (!user) return jsonResponse({ message: "Unauthorized" }, { status: 401 });

  const supabase = createServiceClient();
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("user_id,status,deleted_at,is_synthetic_user")
    .eq("user_id", user.id)
    .maybeSingle();

  if (profileError) return jsonResponse({ message: profileError.message }, { status: 400 });
  if (!profile) return jsonResponse({ message: "Profile not found" }, { status: 404 });
  if (profile.is_synthetic_user === true) {
    return jsonResponse({ message: "Synthetic profiles cannot use account deletion." }, { status: 400 });
  }

  const { data: deletionRequest, error: deletionError } = await supabase
    .rpc("service_begin_account_deletion", { target_user_id: user.id });
  if (deletionError) return jsonResponse({ message: deletionError.message }, { status: 400 });

  const { error: signOutError } = await supabase.auth.admin.signOut(authToken, "global");
  if (signOutError) {
    console.warn("Unable to revoke deleted account sessions", signOutError.message);
  }

  return jsonResponse({ data: { ...deletionRequest, authSessionRevoked: !signOutError } });
});

import { jsonResponse, optionsResponse } from "../_shared/cors.ts";
import { createServiceClient, getUserFromRequest } from "../_shared/supabase.ts";

const allowedActions = new Set(["like", "pass", "superlike", "undo"]);

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return optionsResponse();
  if (request.method !== "POST") return jsonResponse({ message: "Method not allowed" }, { status: 405 });

  const user = await getUserFromRequest(request);
  if (!user) return jsonResponse({ message: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const profileId = typeof body.profileId === "string" ? body.profileId.trim() : "";
  const action = typeof body.action === "string" ? body.action.trim().toLowerCase() : "";
  if (!profileId || !allowedActions.has(action)) {
    return jsonResponse({ message: "A valid profileId and dating action are required" }, { status: 400 });
  }

  const supabase = createServiceClient();
  const { data, error } = await supabase.rpc("service_perform_dating_action", {
    actor_user_id: user.id,
    target_user_id: profileId,
    action_value: action,
  });

  if (error) {
    const message = error.message || "Unable to save dating action";
    const status = /limit|too many/i.test(message) ? 429 : /not available|requires|different profiles/i.test(message) ? 403 : 400;
    return jsonResponse({ message }, { status });
  }

  return jsonResponse({ data });
});
